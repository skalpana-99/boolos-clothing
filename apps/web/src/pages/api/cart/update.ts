import type { APIRoute } from 'astro';
import { sameOrigin } from '@surge/ui/features/add-to-cart/add-to-cart.server.ts';
import { shop } from '../../../lib/shop.ts';
import { shopper } from '../../../lib/session.ts';
import { reasonOf } from '../../../lib/messages.ts';
import { MAX_LINE_QTY } from '../../../content/cart.ts';

/**
 * Change one line's quantity from the cart drawer's stepper (JSON {lineId, qty}, same-origin only), through the ports
 * layer. qty 0 removes the line; the shop keeps a line at 12 or fewer. Answers with the cart's new item count.
 */
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export const POST: APIRoute = async ({ request, cookies }) => {
  if (!sameOrigin(request)) return json(403, { ok: false, message: 'This request was refused.' });
  let lineId: string;
  let qty: number;
  try {
    const body = (await request.json()) as { lineId?: unknown; qty?: unknown };
    if (typeof body.lineId !== 'string' || !body.lineId || body.lineId.length > 200) throw new TypeError();
    qty = Number(body.qty);
    if (!Number.isInteger(qty) || qty < 0) throw new TypeError();
    lineId = body.lineId;
  } catch {
    return json(400, { ok: false, message: 'Choose a quantity.' });
  }
  try {
    const cart = await shop().updateCart(shopper(cookies), { lineId, qty: Math.min(qty, MAX_LINE_QTY) });
    return json(200, { ok: true, itemCount: cart.itemCount });
  } catch (err) {
    const reason = reasonOf(err);
    const status = reason === 'not_found' ? 404 : reason === 'cart_closed' ? 409 : reason === 'erp_unreachable' ? 503 : 400;
    return json(status, { ok: false, reason });
  }
};
