import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PortsError, type CatalogueItem } from '../src/index.ts';
import { CONTACT, ctx, setup } from './helpers.ts';

const reason = (r: string) => (err: unknown) => err instanceof PortsError && err.reason === r;

const v = (uid: string, Colour: string, Size: string, priceMinor: number, sellableQty: number) => ({
  uid, sku: uid, options: { Colour, Size }, priceMinor, compareAtMinor: null,
  availability: (sellableQty === 0 ? 'out' : sellableQty <= 3 ? 'low' : 'in_stock') as 'out' | 'low' | 'in_stock',
  purchasable: sellableQty > 0, sellableQty,
});

const TEE: CatalogueItem = {
  uid: 'tee', handle: 'tee', title: 'Tee', summary: '', priceMinor: 100000, compareAtMinor: null, currency: 'LKR',
  availability: 'in_stock', purchasable: true, images: [], collections: ['tops'], sellableQty: 7, vendor: 'Acme',
  options: [{ name: 'Colour', values: [{ value: 'Black', swatch: '#000' }, { value: 'White', swatch: '#fff' }] }, { name: 'Size', values: [{ value: 'M' }, { value: 'L' }] }],
  variants: [v('tee-black-m', 'Black', 'M', 100000, 5), v('tee-black-l', 'Black', 'L', 120000, 2), v('tee-white-m', 'White', 'M', 100000, 0)],
};
const MUG: CatalogueItem = {
  uid: 'mug', handle: 'mug', title: 'Mug', summary: '', priceMinor: 50000, compareAtMinor: null, currency: 'LKR',
  availability: 'in_stock', purchasable: true, images: [], collections: [], sellableQty: 10,
};
const catalogue = { products: [TEE, MUG], collections: [], delivery: [{ id: 'courier', kind: 'delivery' as const, label: 'Courier', feeMinor: 45000, etaDays: null, areas: [] }] };

test('products show options and variants but never stock numbers', async () => {
  const { ports } = setup({ catalogue });
  const tee = await ports.getProduct('tee');
  assert.equal(tee?.variants?.length, 3);
  assert.equal(tee?.options?.[0].values[0].swatch, '#000');
  assert.ok(tee?.variants?.every((x) => !('sellableQty' in x)));
  assert.equal(tee?.variants?.find((x) => x.uid === 'tee-white-m')?.availability, 'out');
});

test('a product with variants needs a variant; each variant is its own line at its own price', async () => {
  const { ports } = setup({ catalogue });
  await assert.rejects(ports.addToCart(ctx(), { handle: 'tee', qty: 1 }), reason('invalid_input'));
  await assert.rejects(ports.addToCart(ctx(), { handle: 'tee', qty: 1, variant: 'nope' }), reason('not_found'));
  await assert.rejects(ports.addToCart(ctx(), { handle: 'tee', qty: 1, variant: 'tee-white-m' }), reason('not_purchasable'));
  await assert.rejects(ports.addToCart(ctx(), { handle: 'mug', qty: 1, variant: 'tee-black-m' }), reason('invalid_input'));
  await ports.addToCart(ctx(), { handle: 'tee', qty: 1, variant: 'tee-black-m' });
  await ports.addToCart(ctx(), { handle: 'tee', qty: 1, variant: 'tee-black-m' });
  const cart = await ports.addToCart(ctx(), { handle: 'tee', qty: 1, variant: 'tee-black-l' });
  assert.equal(cart.lines.length, 2);
  const [m, l] = cart.lines;
  assert.equal(m.qty, 2);
  assert.equal(m.productUid, 'tee');
  assert.deepEqual(m.options, [{ name: 'Colour', value: 'Black' }, { name: 'Size', value: 'M' }]);
  assert.equal(l.unitMinor, 120000);
  assert.equal(cart.subtotalMinor, 320000);
});

test('stock is held per variant and the quote names the option', async () => {
  const { ports } = setup({ catalogue });
  await ports.addToCart(ctx(1), { handle: 'tee', qty: 2, variant: 'tee-black-l' });
  await ports.setContact(ctx(1), CONTACT);
  await ports.setFulfilment(ctx(1), { optionId: 'courier' });
  const quote = await ports.quoteCheckout(ctx(1));
  assert.equal(quote.lines[0].title, 'Tee, Black / L');
  assert.equal(quote.subtotalMinor, 240000);
  assert.equal(quote.totalMinor, 285000);
  // The other shopper can't get the last two Black / L while they are held, but Black / M is fine.
  await ports.addToCart(ctx(2), { handle: 'tee', qty: 1, variant: 'tee-black-l' });
  await ports.setContact(ctx(2), CONTACT);
  await ports.setFulfilment(ctx(2), { optionId: 'courier' });
  await assert.rejects(ports.quoteCheckout(ctx(2)), reason('out_of_stock'));
});
