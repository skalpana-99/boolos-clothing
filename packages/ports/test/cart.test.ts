import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PortsError } from '../src/index.ts';
import { ctx, setup } from './helpers.ts';

const reason = (r: string) => (err: unknown) => err instanceof PortsError && err.reason === r;

test('catalogue hides stock numbers and filters by collection', async () => {
  const { ports } = setup();
  const all = await ports.getProducts();
  assert.ok(all.length >= 5);
  assert.ok(all.every((p) => !('sellableQty' in p)));
  const gifts = await ports.getProducts({ collection: 'gifts' });
  assert.ok(gifts.every((p) => p.collections.includes('gifts')));
  assert.equal((await ports.getProduct('ceramic-mug'))?.compareAtMinor, 220000);
  assert.equal(await ports.getProduct('nope'), null);
  assert.equal((await ports.getCollection('new-in'))?.title, 'New in');
});

test('add, update and remove lines; totals are minor units', async () => {
  const { ports } = setup();
  let cart = await ports.addToCart(ctx(), { handle: 'ceramic-mug', qty: 2 });
  cart = await ports.addToCart(ctx(), { handle: 'ceramic-mug', qty: 1 });
  assert.equal(cart.lines.length, 1);
  assert.equal(cart.lines[0].qty, 3);
  assert.equal(cart.lines[0].compareAtMinor, 220000);
  assert.equal(cart.subtotalMinor, 540000);
  cart = await ports.updateCart(ctx(), { lineId: cart.lines[0].lineId, qty: 1 });
  assert.equal(cart.itemCount, 1);
  cart = await ports.removeFromCart(ctx(), cart.lines[0].lineId);
  assert.equal(cart.lines.length, 0);
});

test('carts are per session', async () => {
  const { ports } = setup();
  await ports.addToCart(ctx(1), { handle: 'notebook', qty: 1 });
  assert.equal((await ports.getCart(ctx(2))).lines.length, 0);
});

test('bad input and unsellable products are refused', async () => {
  const { ports } = setup();
  await assert.rejects(ports.addToCart(ctx(), { handle: 'notebook', qty: 0 }), reason('invalid_input'));
  await assert.rejects(ports.addToCart(ctx(), { handle: 'notebook', qty: 100 }), reason('invalid_input'));
  await assert.rejects(ports.addToCart(ctx(), { handle: 'wooden-tray', qty: 1 }), reason('not_purchasable'));
  await assert.rejects(ports.addToCart(ctx(), { handle: 'missing', qty: 1 }), reason('not_found'));
  await assert.rejects(ports.getCart({ sessionId: 'short' }), reason('forbidden'));
});

test('a line never goes over 99', async () => {
  const { ports } = setup();
  await ports.addToCart(ctx(), { handle: 'notebook', qty: 90 });
  const cart = await ports.addToCart(ctx(), { handle: 'notebook', qty: 20 });
  assert.equal(cart.lines[0].qty, 99);
});

test('the catalogue keeps serving the last good copy when the ERP fails', async () => {
  const { ports, mock } = setup();
  await ports.getProducts();
  mock.faults.catalogue = true;
  assert.ok((await ports.getProducts()).length > 0);
});
