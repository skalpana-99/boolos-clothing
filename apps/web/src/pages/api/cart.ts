import type { APIRoute } from 'astro';
import { shop } from '../../lib/shop.ts';
import { shopper } from '../../lib/session.ts';
import { backWithError, redirect } from '../../lib/messages.ts';
import { MAX_LINE_QTY } from '../../content/cart.ts';

/** Basket changes from plain HTML forms (works without JavaScript). Only same-site paths are allowed as `back`. */
export const POST: APIRoute = async ({ request, cookies, url }) => {
  const form = await request.formData();
  const op = String(form.get('op') ?? '');
  // Only ever send the shopper back to a page on this site (no open redirect, even for odd paths like /\\evil.com).
  const parsed = new URL(String(form.get('back') ?? '/cart'), url.origin);
  const back = parsed.origin === url.origin ? parsed.pathname + parsed.search : '/cart';
  const ctx = shopper(cookies);
  try {
    if (op === 'add') {
      await shop().addToCart(ctx, { handle: String(form.get('handle') ?? ''), qty: Number(form.get('qty') ?? 1) });
      return redirect(`${back}${back.includes('?') ? '&' : '?'}added=1`);
    }
    // The shop keeps a line at 12 or fewer (MAX_LINE_QTY); the ports contract allows more.
    if (op === 'update') await shop().updateCart(ctx, { lineId: String(form.get('lineId') ?? ''), qty: Math.min(Number(form.get('qty') ?? 0), MAX_LINE_QTY) });
    else if (op === 'remove') await shop().removeFromCart(ctx, String(form.get('lineId') ?? ''));
    else return new Response('Unknown basket action', { status: 400 });
    return redirect(back);
  } catch (err) {
    return backWithError(back, err);
  }
};
