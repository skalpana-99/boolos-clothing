// Server side of add-to-cart: the site's same-origin route calls this with its ports and the shopper's session.
// Replaces the original add-to-cart.server.api.ts, which forwarded to Dose's commerce API with the cart credential: here
// the ports layer (mock or storefront adapter) does the work, and no credential or token ever reaches the browser.
import { isRecord } from './add-to-cart.api.ts';
import { validateCartLine } from './add-to-cart.service.ts';
import type { AddToCartPorts, CartRouteResult } from './add-to-cart.types.ts';

const failure = (status: number, reason: string, uncertain = false): CartRouteResult => ({ status, body: { ok: false, reason, uncertain } });

/** Refusals from the ports layer that leave the basket unchanged, and how they are reported. */
const REFUSED: Record<string, [number, string]> = {
  invalid_input: [400, 'invalid_selection'],
  not_found: [404, 'not_found'],
  not_purchasable: [409, 'not_purchasable'],
  out_of_stock: [409, 'out_of_stock'],
  cart_full: [409, 'cart_full'],
  cart_closed: [409, 'cart_already_ordered'],
  erp_unreachable: [503, 'unavailable'],
};

/** Same-origin check: the request must come from a page of this site. */
export function sameOrigin(request: Request): boolean {
  const host = request.headers.get('host');
  return !!host && request.headers.get('origin') === `${new URL(request.url).protocol}//${host}`;
}

export async function addLineRoute(request: Request, ports: AddToCartPorts, ctx: { sessionId: string }): Promise<CartRouteResult> {
  if (!sameOrigin(request)) return failure(403, 'refused');
  let line;
  try {
    const body: unknown = await request.json();
    if (!isRecord(body) || !Array.isArray(body.lines) || body.lines.length !== 1) throw new TypeError('Expected one line.');
    line = validateCartLine(body.lines[0]);
  } catch {
    return failure(400, 'invalid_selection');
  }
  if (line.variant !== undefined) return failure(400, 'variant_not_expected');
  try {
    const cart = await ports.addToCart(ctx, { handle: line.handle, qty: line.qty });
    const added = cart.lines.find((l) => l.handle === line.handle);
    if (!added) return failure(502, 'unconfirmed', true);
    return { status: 200, body: { ok: true, cart_id: cart.id, item_count: cart.itemCount, lines: [{ ...line, line_id: added.lineId }] } };
  } catch (err) {
    const reason = (err as { reason?: unknown }).reason;
    const known = typeof reason === 'string' && Object.hasOwn(REFUSED, reason) ? REFUSED[reason] : null;
    // Anything unexpected might have happened after the add was written: say so, never claim it failed.
    return known ? failure(known[0], known[1]) : failure(502, 'unconfirmed', true);
  }
}
