import type { APIRoute } from 'astro';
import { sameOrigin } from '@surge/ui/features/add-to-cart/add-to-cart.server.ts';
import { shop } from '../../../lib/shop.ts';
import { shopper } from '../../../lib/session.ts';
import { reasonOf } from '../../../lib/messages.ts';
import { MAX_LINE_QTY } from '../../../content/cart.ts';

/*
 * Add one line to the basket from the product page. Two ways in, one route:
 *   - JSON ({ handle, qty, variant? } or { lines: [{ ... }] }): answers JSON with the basket's item count;
 *   - a plain HTML form (no JavaScript): answers with a redirect back to the product page (?added=1 or ?error=<code>).
 * Same-origin only. The ports layer does the add (mock in demo, connector on staging and live); nothing about the ERP
 * or any credential reaches the browser. `variant` is the variant's uid and is needed for products that have variants.
 */
const HANDLE = /^[a-z0-9][a-z0-9-]{0,198}$/;
const STATUS: Record<string, number> = { invalid_input: 400, not_found: 404, not_purchasable: 409, out_of_stock: 409, cart_full: 409, cart_closed: 409, erp_unreachable: 503 };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const see = (location: string) => new Response(null, { status: 303, headers: { location } });

function pick(raw: unknown): { handle: string; qty: number; variant?: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const first = Array.isArray(r.lines) && r.lines.length === 1 ? (r.lines[0] as Record<string, unknown>) : r;
  const handle = typeof first.handle === 'string' ? first.handle : '';
  const qty = Number(first.qty ?? 1);
  const variant = typeof first.variant === 'string' && first.variant.trim() ? first.variant.trim() : undefined;
  if (!HANDLE.test(handle) || !Number.isInteger(qty) || qty < 1 || qty > 99) return null;
  return { handle, qty, ...(variant ? { variant } : {}) };
}

/** Only ever send the shopper back to a path on this site (no open redirect, even for odd paths like //evil.com). */
const safeBack = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '');
  return /^\/(?![/\\])[A-Za-z0-9/_.-]*$/.test(s) ? s : '/cart';
};

export const POST: APIRoute = async ({ request, cookies }) => {
  const isJson = (request.headers.get('content-type') ?? '').includes('application/json');
  if (!sameOrigin(request)) return isJson ? json(403, { ok: false, reason: 'refused', uncertain: false }) : new Response('Refused', { status: 403 });

  let line: ReturnType<typeof pick> = null;
  let back = '/cart';
  try {
    if (isJson) {
      line = pick(await request.json());
    } else {
      const form = await request.formData();
      line = pick(Object.fromEntries(form));
      // Without JavaScript the form carries option.<Name> choices instead of the variant uid: find the variant here.
      if (line && !line.variant) {
        const product = await shop().getProduct(line.handle);
        if (product?.variants?.length) {
          const chosen = Object.fromEntries([...form.entries()].filter(([k]) => k.startsWith('option.')).map(([k, v]) => [k.slice(7), String(v)]));
          const hits = product.variants.filter((v) => Object.entries(v.options).every(([k, val]) => chosen[k] === val));
          const missingSize = !chosen.Size && product.options?.some((o) => o.name === 'Size');
          if (hits.length !== 1) return see(`${safeBack(form.get('back'))}?error=${missingSize ? 'choose_size' : 'invalid_input'}`);
          line = { ...line, variant: hits[0]!.uid };
        }
      }
      back = safeBack(form.get('back'));
    }
  } catch {
    line = null;
  }
  if (!line) return isJson ? json(400, { ok: false, reason: 'invalid_selection', uncertain: false }) : see(`${back}?error=invalid_input`);

  try {
    let cart = await shop().addToCart(shopper(cookies), line);
    // The shop keeps at most MAX_LINE_QTY of one item per line (the ports contract allows more).
    const over = cart.lines.find((l) => l.uid === (line!.variant ?? l.uid) && l.handle === line!.handle && l.qty > MAX_LINE_QTY);
    if (over) cart = await shop().updateCart(shopper(cookies), { lineId: over.lineId, qty: MAX_LINE_QTY });
    const added = cart.lines.find((l) => l.handle === line!.handle);
    if (isJson) return json(200, { ok: true, cart_id: cart.id, item_count: cart.itemCount, itemCount: cart.itemCount, lines: added ? [{ ...line, line_id: added.lineId }] : [] });
    return see(`${back}?added=1`);
  } catch (err) {
    const reason = reasonOf(err);
    if (isJson) return json(STATUS[reason] ?? 502, { ok: false, reason, uncertain: !(reason in STATUS) });
    return see(`${back}?error=${reason}`);
  }
};
