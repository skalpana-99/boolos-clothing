// Server side of the order note: the site's routes call these with their ports and the shopper's session. Replaces
// The original order-note.server.api.ts (Dose commerce API with the cart credential). When the site's ports layer has no
// order notes (ours has none yet), reading says so and saving is refused, never faked.
import { sameOrigin } from '../add-to-cart/add-to-cart.server.ts';
import { isRecord } from '../add-to-cart/add-to-cart.api.ts';
import { validateOrderNote } from './order-note.service.ts';
import type { OrderNotePorts, OrderNoteReadResult, OrderNoteRouteResult } from './order-note.types.ts';

const failure = (status: number, reason: string, uncertain = false): OrderNoteRouteResult => ({ status, body: { ok: false, reason, uncertain } });
const reasonOf = (err: unknown) => (err as { reason?: unknown }).reason;

/** For the page: the saved note, or why there is none to edit. */
export async function loadOrderNote(ports: OrderNotePorts, ctx: { sessionId: string }): Promise<OrderNoteReadResult> {
  if (!ports.getOrderNote) return { ok: false, reason: 'note_not_supported', uncertain: false };
  try {
    return { ok: true, order_note: await ports.getOrderNote(ctx) };
  } catch (err) {
    return { ok: false, reason: reasonOf(err) === 'cart_empty' ? 'cart_missing' : 'unavailable', uncertain: false };
  }
}

export async function saveNoteRoute(request: Request, ports: OrderNotePorts, ctx: { sessionId: string }): Promise<OrderNoteRouteResult> {
  if (!sameOrigin(request)) return failure(403, 'refused');
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return failure(400, 'order_note_not_text');
  }
  if (!isRecord(body) || !('order_note' in body)) return failure(400, 'order_note_not_text');
  const parsed = validateOrderNote(body.order_note);
  if (!parsed.ok) return failure(400, parsed.reason);
  if (!ports.setOrderNote) return failure(501, 'note_not_supported');
  try {
    const saved = await ports.setOrderNote(ctx, parsed.note);
    return { status: 200, body: { ok: true, order_note: saved } };
  } catch (err) {
    const reason = reasonOf(err);
    if (reason === 'cart_empty' || reason === 'not_found') return failure(409, 'cart_missing');
    if (reason === 'cart_closed') return failure(409, 'cart_already_ordered');
    return failure(502, 'unconfirmed', true);
  }
}
