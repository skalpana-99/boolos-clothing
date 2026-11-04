// The original add-to-cart tests (SC-component tests/add-to-cart.test.ts), adapted: lines are keyed by handle, replies
// carry the item count, and her Dose commerce-API proxy tests become tests of our route over a fake ports layer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCartReply, requestAddToCart } from '../features/add-to-cart/add-to-cart.api.ts';
import { addSelectedToCart, selectionFromForm, validateCartLine } from '../features/add-to-cart/add-to-cart.service.ts';
import { addLineRoute } from '../features/add-to-cart/add-to-cart.server.ts';
import type { AddToCartPorts, CartLine, CartReply } from '../features/add-to-cart/add-to-cart.types.ts';

const line: CartLine = { handle: 'everyday-tote', qty: 2 };
const success = (selected = line) => ({ ok: true as const, cart_id: 'cart-1', item_count: 2, lines: [{ ...selected, line_id: 'line-1' }] });
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

test('selection validates product, positive integer quantity and selected variant without accepting prices', () => {
  assert.deepEqual(validateCartLine({ ...line, price_minor: 1, variant: ' SIZE-M ' }), { ...line, variant: 'SIZE-M' });
  for (const invalid of [null, {}, { ...line, handle: '../admin' }, { ...line, handle: '' }, { ...line, variant: {} }, { ...line, variant: '' }]) {
    assert.throws(() => validateCartLine(invalid), TypeError);
  }
  for (const qty of [0, -1, 1.2, NaN, Infinity, '2', 100, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => validateCartLine({ ...line, qty }), TypeError);
  }
});

test('form selection reads the current stepper and rejects missing required variants and invalid quantity strings', () => {
  const form = new FormData();
  form.set('handle', line.handle); form.set('qty', '2');
  assert.deepEqual(selectionFromForm(form, false), line);
  assert.throws(() => selectionFromForm(form, true), /Choose a product option/);
  form.set('variant', 'SIZE-M');
  assert.deepEqual(selectionFromForm(form, true), { ...line, variant: 'SIZE-M' });
  for (const qty of ['', ' ', '1.5', '2e2', '-2']) {
    form.set('qty', qty); assert.throws(() => selectionFromForm(form, true), TypeError);
  }
});

test('success requires a matching product, quantity, variant, line id, item count and success envelope', () => {
  assert.equal(parseCartReply(success(), 200, line).ok, true);
  for (const body of [null, {}, { ...success(), cart_id: '' }, { ...success(), lines: [] }, { ...success(), item_count: 1 },
    success({ ...line, qty: 1 }), success({ ...line, handle: 'other' }), success({ ...line, variant: 'OTHER' })]) {
    const parsed = parseCartReply(body, 200, line);
    assert.equal(parsed.ok, false);
    if (!parsed.ok) assert.equal(parsed.uncertain, true);
  }
  assert.equal(parseCartReply(success(), 500, line).ok, false);
});

test('browser API uses only the same-origin route and forwards the selected variant and quantity', async () => {
  let calls = 0;
  const selected = { ...line, variant: 'SIZE-M' };
  const fetcher = (async (url, init) => {
    calls++; assert.equal(url, '/api/cart/lines');
    assert.equal(init?.credentials, 'same-origin');
    assert.deepEqual(JSON.parse(String(init?.body)), { lines: [selected] });
    return response(success(selected));
  }) as typeof fetch;
  assert.equal((await requestAddToCart(selected, undefined, fetcher)).ok, true);
  assert.equal(calls, 1);
});

test('lost responses and malformed successful replies are uncertain and are never retried', async () => {
  for (const fail of [async () => { throw new Error('network'); }, async () => new Response('not JSON'), async () => response({ ok: true })]) {
    let calls = 0;
    const result = await requestAddToCart(line, undefined, (async () => { calls++; return fail(); }) as typeof fetch);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.uncertain, true);
    assert.equal(calls, 1);
  }
});

test('simultaneous requests from different buttons cannot create competing cart sessions', async () => {
  let finish!: (value: Response) => void;
  const first = requestAddToCart(line, undefined, (() => new Promise<Response>((resolve) => { finish = resolve; })) as typeof fetch);
  const second = await requestAddToCart(line, undefined, (async () => { throw new Error('must not send a second request'); }) as typeof fetch);
  assert.deepEqual(second, { ok: false, reason: 'cart_busy', uncertain: false });
  finish(response(success()));
  assert.equal((await first).ok, true);
});

test('service distinguishes success, definite refusals, unavailable service and uncertain outcomes', async () => {
  for (const [reply, state, words] of [
    [success(), 'success', '2 items'],
    [{ ok: false, reason: 'out_of_stock', uncertain: false }, 'error', 'sold out'],
    [{ ok: false, reason: 'unavailable', uncertain: false }, 'error', 'could not be reached'],
    [{ ok: false, reason: 'unconfirmed', uncertain: true }, 'uncertain', 'Check your cart'],
    [{ ok: false, reason: 'toString', uncertain: false }, 'error', 'could not be added'],
  ] as const) {
    const result = await addSelectedToCart(line, undefined, async () => reply as CartReply);
    assert.equal(result.state, state); assert.ok(result.message.includes(words), result.message);
  }
  assert.equal((await addSelectedToCart(line, undefined, async () => success())).itemCount, 2);
});

// ---------- The site's route over the ports layer ----------
const req = (body: unknown, origin = 'https://shop.example.test') => new Request('https://shop.example.test/api/cart/lines', {
  method: 'POST', headers: { host: 'shop.example.test', origin, 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body),
});
const ctx = { sessionId: 's1' };
const portsWith = (impl: AddToCartPorts['addToCart']) => {
  const calls: unknown[] = [];
  return { calls, ports: { addToCart: async (c, i) => { calls.push([c, i]); return impl(c, i); } } as AddToCartPorts };
};
const cart = { id: 'cart-1', itemCount: 3, lines: [{ lineId: 'line-1', handle: 'everyday-tote', qty: 3 }] };

test('route: adds through the ports layer and confirms with the line and item count; no token in the reply', async () => {
  const { ports, calls } = portsWith(async () => cart);
  const r = await addLineRoute(req({ lines: [line] }), ports, ctx);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, cart_id: 'cart-1', item_count: 3, lines: [{ ...line, line_id: 'line-1' }] });
  assert.deepEqual(calls, [[ctx, { handle: 'everyday-tote', qty: 2 }]]);
  assert.equal(parseCartReply(r.body, r.status, line).ok, true, 'the browser accepts the route reply');
});

test('route: other origins, bad JSON, several lines, bad quantities and variants are refused before any write', async () => {
  const { ports, calls } = portsWith(async () => cart);
  assert.equal((await addLineRoute(req({ lines: [line] }, 'https://evil.example'), ports, ctx)).status, 403);
  for (const body of ['not json', { lines: [] }, { lines: [line, line] }, { lines: [{ ...line, qty: 0 }] }]) {
    assert.equal((await addLineRoute(req(body), ports, ctx)).status, 400);
  }
  const v = await addLineRoute(req({ lines: [{ ...line, variant: 'SIZE-M' }] }), ports, ctx);
  assert.deepEqual(v.body, { ok: false, reason: 'variant_not_expected', uncertain: false });
  assert.equal(calls.length, 0);
});

test('route: ports refusals are definite errors; anything unexpected is uncertain, never "failed"', async () => {
  for (const [reason, status, said] of [['out_of_stock', 409, 'out_of_stock'], ['not_found', 404, 'not_found'], ['cart_closed', 409, 'cart_already_ordered'], ['erp_unreachable', 503, 'unavailable']] as const) {
    const { ports } = portsWith(async () => { throw Object.assign(new Error('no'), { reason }); });
    const r = await addLineRoute(req({ lines: [line] }), ports, ctx);
    assert.equal(r.status, status);
    assert.deepEqual(r.body, { ok: false, reason: said, uncertain: false });
  }
  for (const impl of [async () => { throw new Error('socket hang up'); }, async () => ({ ...cart, lines: [] })] as AddToCartPorts['addToCart'][]) {
    const r = await addLineRoute(req({ lines: [line] }), portsWith(impl).ports, ctx);
    assert.deepEqual(r.body, { ok: false, reason: 'unconfirmed', uncertain: true });
  }
});
