import { PortsError, type Ports } from '@surge/ports';
import type { BuiltPorts, DevTools } from './ports-build.ts';

/*
 * The web server's side of the shop split: every ports call goes to the private commerce service
 * (commerce/server.ts) over Railway's private network, so the public web server never holds ERP keys,
 * the ports secret or the shop database. Same Ports shape, so pages do not know the difference.
 */

/** Every Ports method the commerce service answers. Anything else is refused on both sides. */
export const PORTS_METHODS = [
  'getProducts', 'getProduct', 'getCollections', 'getCollection', 'browse', 'getDeals',
  'getCart', 'addToCart', 'updateCart', 'removeFromCart', 'getDeliveryOptions', 'getContact', 'setContact', 'setFulfilment',
  'quoteCheckout', 'startPayment', 'getOrderStatus',
  'signIn', 'signOut', 'getCustomer', 'getMyOrders', 'trackOrder', 'register', 'verifyEmail', 'resendVerification',
  'requestPasswordReset', 'resetPassword', 'setupAccount', 'updateProfile', 'changePassword',
  'listAddresses', 'saveAddress', 'deleteAddress', 'setDefaultAddress', 'flushCustomerSync',
] as const satisfies readonly (keyof Ports)[];

/** Extra calls: the mock's test helpers (mock adapter only) and the feed sync status (for /healthz/stats). */
export const EXTRA_METHODS = ['dev.outbox', 'dev.describe', 'dev.settle', 'feedSync.status'] as const;

export const SECRET_HEADER = 'x-commerce-secret';

export function remotePorts(baseUrl: string, secret: string, adapter: BuiltPorts['adapter']): BuiltPorts {
  const base = baseUrl.replace(/\/+$/, '');
  const call = async (name: string, args: unknown[]) => {
    const res = await fetch(`${base}/rpc/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', [SECRET_HEADER]: secret },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(30_000),
    });
    const body = (await res.json().catch(() => null)) as { ok?: unknown; error?: { reason: string; message: string; status: number; field?: string } } | null;
    if (body && 'ok' in body) return body.ok;
    // A PortsError comes back as itself, so forms still show the right message next to the right field.
    if (body?.error) throw new PortsError(body.error.reason as never, body.error.message, body.error.status, body.error.field);
    throw new Error(`commerce service answered ${res.status} for ${name}`);
  };
  const methods = Object.fromEntries(PORTS_METHODS.map((m) => [m, (...args: unknown[]) => call(m, args)]));
  const dev: DevTools | undefined = adapter === 'mock'
    ? {
        outbox: (to) => call('dev.outbox', [to]) as never,
        describe: (ref, cv) => call('dev.describe', [ref, cv]) as never,
        settle: (ref, cv, outcome) => call('dev.settle', [ref, cv, outcome]) as never,
      }
    : undefined;
  const feedSync = { status: () => call('feedSync.status', []) } as unknown as BuiltPorts['feedSync'];
  return { adapter, ...methods, ...(dev ? { dev } : {}), feedSync } as unknown as BuiltPorts;
}

/** The commerce service's handler for one call: checks the name against the allow list, runs it, wraps the answer. */
export async function handleRpc(ports: BuiltPorts, name: string, args: unknown): Promise<{ status: number; body: unknown }> {
  if (!Array.isArray(args)) return { status: 400, body: { error: { reason: 'invalid', message: 'Arguments must be a list.', status: 400 } } };
  const fn = (PORTS_METHODS as readonly string[]).includes(name)
    ? (ports as unknown as Record<string, (...a: unknown[]) => unknown>)[name]?.bind(ports)
    : name === 'feedSync.status' && ports.feedSync
      ? () => ports.feedSync!.status()
      : name.startsWith('dev.') && ports.dev && (EXTRA_METHODS as readonly string[]).includes(name)
        ? (ports.dev as unknown as Record<string, (...a: unknown[]) => unknown>)[name.slice(4)]
        : undefined;
  if (!fn) return { status: 404, body: { error: { reason: 'not_found', message: 'Unknown call.', status: 404 } } };
  try {
    return { status: 200, body: { ok: (await fn(...args)) ?? null } };
  } catch (err) {
    if (err instanceof PortsError) return { status: 200, body: { error: { reason: err.reason, message: err.message, status: err.status, field: err.field } } };
    // Anything else stays in the commerce log; the web server sees a plain failure, never a stack or an ERP detail.
    console.error(JSON.stringify({ event: 'rpc_failed', call: name, error: err instanceof Error ? err.message : String(err) }));
    return { status: 500, body: { failed: true } };
  }
}
