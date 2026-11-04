// From the SC-component library (add-to-cart.api.ts). Browser-safe: it only calls the site's same-origin route.
// Changed: lines are keyed by handle; ids are opaque strings (not necessarily UUIDs); a confirmed add means the basket
// now has a line for that product (the ports layer merges repeat adds into one line).
import type { CartLine, CartReply } from './add-to-cart.types.ts';

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
export const HANDLE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
const id = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 200;

let requestInProgress = false;

export function parseCartReply(body: unknown, status: number, line: CartLine): CartReply {
  if (isRecord(body) && body.ok === false && (status < 500 || typeof body.uncertain === 'boolean')) {
    return {
      ok: false,
      reason: typeof body.reason === 'string' ? body.reason : 'refused',
      uncertain: body.uncertain === true,
    };
  }
  if (status >= 200 && status < 300 && isRecord(body) && body.ok === true && id(body.cart_id)
    && typeof body.item_count === 'number' && Number.isSafeInteger(body.item_count) && body.item_count >= line.qty
    && Array.isArray(body.lines) && body.lines.length === 1) {
    const added = body.lines[0];
    if (isRecord(added) && id(added.line_id) && added.handle === line.handle && added.qty === line.qty
      && added.variant === line.variant) {
      return { ok: true, cart_id: body.cart_id, item_count: body.item_count, lines: [{ ...line, line_id: added.line_id }] };
    }
  }
  return { ok: false, reason: 'unconfirmed', uncertain: true };
}

export async function requestAddToCart(line: CartLine, endpoint = '/api/cart/lines', fetcher: typeof fetch = fetch): Promise<CartReply> {
  // Different buttons on one page must not create competing first-cart sessions.
  if (requestInProgress) return { ok: false, reason: 'cart_busy', uncertain: false };
  requestInProgress = true;
  try {
    const response = await fetcher(endpoint, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ lines: [line] }),
    });
    return parseCartReply(await response.json(), response.status, line);
  } catch {
    // A lost response does not prove the non-idempotent add failed. Never retry automatically.
    return { ok: false, reason: 'unconfirmed', uncertain: true };
  } finally {
    requestInProgress = false;
  }
}
