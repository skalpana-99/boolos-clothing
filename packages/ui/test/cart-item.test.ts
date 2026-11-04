// The original cart-item tests (SC-component tests/cart-item.test.ts), adapted: lines come from the ports layer and money is
// the site's format function. Its removal tests are unchanged; route tests over a fake ports layer are added.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { removeCartItem, toCartItem } from '../features/cart-item/cart-item.service.ts';
import { requestRemoveCartItem } from '../features/cart-item/cart-item.api.ts';
import { removeLineRoute } from '../features/cart-item/cart-item.server.ts';
import type { CartItemPorts, CartItemSource } from '../features/cart-item/cart-item.types.ts';

const format = (minor: number) => `Rs ${(minor / 100).toLocaleString('en-LK')}`;
const line = (changes: Partial<CartItemSource> = {}): CartItemSource => ({
  lineId: 'line-1', title: 'Track Jacket', qty: 2, unitMinor: 399000, image: { url: '/images/jacket.jpg', alt: 'An olive jacket' },
  options: [{ name: ' Size ', value: 'L' }, { name: 'Colour', value: 'Olive' }], ...changes,
});

test('keeps options and quantity, formats the unit price with the site format, takes the photo from the line', () => {
  const item = toCartItem(line(), format);
  assert.deepEqual(item.options, [{ name: 'Size', value: 'L' }, { name: 'Colour', value: 'Olive' }]);
  assert.equal(item.quantity, 2);
  assert.equal(item.unitPrice, 'Rs 3,990');
  assert.equal(item.image?.alt, 'An olive jacket');
  assert.deepEqual(toCartItem(line({ options: undefined }), format).options, []);
  assert.equal(toCartItem(line({ unitMinor: 0 }), format).unitPrice, 'Rs 0');
});

test('missing/invalid prices and invalid quantities fail instead of displaying zero or rounding', () => {
  for (const unitMinor of [undefined, null, 1.2, -1, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1, '399000']) {
    assert.throws(() => toCartItem(line({ unitMinor: unitMinor as number }), format), RangeError);
  }
  for (const qty of [undefined, null, 0, -1, 1.2, '2', Number.POSITIVE_INFINITY]) {
    assert.throws(() => toCartItem(line({ qty: qty as number }), format), RangeError);
  }
});

test('validates identity and title; keeps opaque ids; no photo means the placeholder; long titles are kept', () => {
  for (const changes of [{ lineId: '' }, { title: ' ' }, { lineId: undefined }]) {
    assert.throws(() => toCartItem(line(changes as Partial<CartItemSource>), format), TypeError);
  }
  const item = toCartItem(line({ lineId: 'opaque cart key / size M', image: null, title: 'Long '.repeat(30) }), format);
  assert.equal(item.id, 'opaque cart key / size M');
  assert.equal(item.image, undefined);
  assert.ok(item.title.length > 80);
});

test('supplied removal handler is called once with the exact identity and must confirm that identity', async () => {
  let calls = 0;
  const result = await removeCartItem('selected-line', async (itemId) => {
    calls++; assert.equal(itemId, 'selected-line'); return { ok: true, itemId };
  });
  assert.deepEqual(result, { state: 'removed', itemId: 'selected-line', itemCount: undefined });
  assert.equal(calls, 1);
  assert.equal((await removeCartItem('selected-line', async () => ({ ok: true, itemId: 'another-line' }))).state, 'uncertain');
  assert.equal((await removeCartItem('l', async () => ({ ok: true, itemId: 'l', itemCount: 3 }))).state, 'removed');
});

test('definite refusal keeps its message; rejected, malformed and unconfirmed results never claim removal or retry', async () => {
  assert.deepEqual(await removeCartItem('line', async () => ({ ok: false, message: 'Please try again.' })), { state: 'error', message: 'Please try again.' });
  for (const handler of [
    async () => { throw new Error('Lost confirmation'); },
    async () => undefined,
    async () => ({ ok: true }),
    async () => ({ ok: false, message: 'Check your cart.', uncertain: true }),
  ]) {
    let calls = 0;
    const result = await removeCartItem('line', async () => { calls++; return handler(); });
    assert.equal(result.state, 'uncertain');
    assert.equal(calls, 1);
  }
});

test('browser request goes only to the same-origin route with the item id', async () => {
  const fetcher = (async (url, init) => {
    assert.equal(url, '/api/cart/remove');
    assert.equal(init?.credentials, 'same-origin');
    assert.deepEqual(JSON.parse(String(init?.body)), { itemId: 'line-1' });
    return new Response(JSON.stringify({ ok: true, itemId: 'line-1' }));
  }) as typeof fetch;
  assert.deepEqual(await requestRemoveCartItem('line-1', undefined, fetcher), { ok: true, itemId: 'line-1' });
});

// ---------- The site's route over the ports layer ----------
const req = (body: unknown, origin = 'https://shop.example.test') => new Request('https://shop.example.test/api/cart/remove', {
  method: 'POST', headers: { host: 'shop.example.test', origin }, body: typeof body === 'string' ? body : JSON.stringify(body),
});
const ctx = { sessionId: 's1' };

test('route: removes through the ports layer and confirms with the new item count', async () => {
  const calls: unknown[] = [];
  const ports: CartItemPorts = { removeFromCart: async (c, id) => { calls.push([c, id]); return { itemCount: 1, lines: [{ lineId: 'other' }] }; } };
  const r = await removeLineRoute(req({ itemId: 'line-1' }), ports, ctx);
  assert.deepEqual(r, { status: 200, body: { ok: true, itemId: 'line-1', itemCount: 1 } });
  assert.deepEqual(calls, [[ctx, 'line-1']]);
});

test('route: other origins and bad input are refused before any write; a line already gone counts as removed', async () => {
  let calls = 0;
  const ports: CartItemPorts = { removeFromCart: async () => { calls++; throw Object.assign(new Error('gone'), { reason: 'not_found' }); } };
  assert.equal((await removeLineRoute(req({ itemId: 'line-1' }, 'https://evil.example'), ports, ctx)).status, 403);
  for (const body of ['not json', {}, { itemId: '' }, { itemId: 5 }]) assert.equal((await removeLineRoute(req(body), ports, ctx)).status, 400);
  assert.equal(calls, 0);
  assert.deepEqual((await removeLineRoute(req({ itemId: 'line-1' }), ports, ctx)).body, { ok: true, itemId: 'line-1' });
});

test('route: a closed basket is a definite refusal; anything unexpected (or the line still there) is uncertain', async () => {
  const closed: CartItemPorts = { removeFromCart: async () => { throw Object.assign(new Error('closed'), { reason: 'cart_closed' }); } };
  const r1 = await removeLineRoute(req({ itemId: 'line-1' }), closed, ctx);
  assert.equal(r1.status, 409);
  assert.equal(r1.body.ok, false);
  for (const ports of [
    { removeFromCart: async () => { throw new Error('socket hang up'); } },
    { removeFromCart: async () => ({ itemCount: 2, lines: [{ lineId: 'line-1' }] }) },
  ] as CartItemPorts[]) {
    const r = await removeLineRoute(req({ itemId: 'line-1' }), ports, ctx);
    assert.equal(r.body.ok, false);
    if (!r.body.ok) assert.equal(r.body.uncertain, true);
  }
});
