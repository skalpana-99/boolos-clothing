// Server side of removing a basket line: the site's same-origin route calls this with its ports and the shopper's session.
import { sameOrigin } from '../add-to-cart/add-to-cart.server.ts';
import type { CartItemPorts, CartItemRemoveReply } from './cart-item.types.ts';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export async function removeLineRoute(request: Request, ports: CartItemPorts, ctx: { sessionId: string }): Promise<{ status: number; body: CartItemRemoveReply }> {
  if (!sameOrigin(request)) return { status: 403, body: { ok: false, message: 'This request was refused.' } };
  let itemId: string;
  try {
    const body: unknown = await request.json();
    if (!isRecord(body) || typeof body.itemId !== 'string' || !body.itemId.trim() || body.itemId.length > 200) throw new TypeError();
    itemId = body.itemId;
  } catch {
    return { status: 400, body: { ok: false, message: 'Choose an item to remove.' } };
  }
  try {
    const cart = await ports.removeFromCart(ctx, itemId);
    if (cart.lines.some((l) => l.lineId === itemId)) return { status: 502, body: { ok: false, message: 'We couldn’t confirm removal. Check your cart before trying again.', uncertain: true } };
    return { status: 200, body: { ok: true, itemId, itemCount: cart.itemCount } };
  } catch (err) {
    const reason = (err as { reason?: unknown }).reason;
    // Not in the basket any more: the shopper's goal already holds.
    if (reason === 'not_found') return { status: 200, body: { ok: true, itemId } };
    if (reason === 'cart_closed') return { status: 409, body: { ok: false, message: 'This basket has already been checked out.' } };
    if (reason === 'erp_unreachable') return { status: 503, body: { ok: false, message: 'The basket could not be reached. Please try again shortly.' } };
    return { status: 502, body: { ok: false, message: 'We couldn’t confirm removal. Check your cart before trying again.', uncertain: true } };
  }
}
