import { test } from 'node:test';
import assert from 'node:assert/strict';
import { packDeal, packLines, packOnSale } from '../src/storefront/packs.ts';
import { FEED, fakeConnector, LISTING, make, SHIRT } from './storefront-fake.ts';

/* Pack Offers (connector feed rows of kind `pack`) as shop deals, and pack instances on the cart (PR #135 names and days). */

const PACK = {
  pack_uid: 'PACK-3CANS', bundle_uid: 'bundle-1', bundle_item: 'CANS-3', size: 3, pack_price_minor: 100000, compare_at_minor: null, currency: 'LKR',
  duplicates_allowed: true, enabled: true, max_per_item: 0, channel: 'dose-web',
  eligible: [{ item_code: 'LIME', storefront_uid: LISTING }, { item_code: 'OXFORD', storefront_uid: SHIRT }],
};
const WINDOW = { display_name: 'Lime week', on_sale_from: '2026-11-17', on_sale_until: '2026-11-23', valid_from: '2026-11-16T18:30:00+00:00', valid_upto: '2026-11-23T18:30:00+00:00' };

test('a Pack Offer is a multi-buy deal; its name and last day come from PR #135 fields, and 0.3.0 (none of them) still works', () => {
  const sellable = new Set([LISTING]); // the shirt has sizes, so it cannot join a pack
  assert.deepEqual(packDeal({ ...PACK, ...WINDOW }, sellable), {
    id: 'pack-PACK-3CANS', kind: 'bundle', title: 'Lime week', headline: 'Buy 3 for LKR 1,000', description: 'Any 3 of these for LKR 1,000.',
    quantity: 3, priceMinor: 100000, productUids: [LISTING], validFrom: '2026-11-17', validTo: '2026-11-23',
  });
  const plain = packDeal(PACK, sellable)!;
  assert.equal(plain.title, 'Any 3');
  assert.equal(plain.validFrom, null);
  assert.equal(plain.validTo, null);
  assert.equal(packDeal({ ...PACK, enabled: false }, sellable), null, 'unticked in the ERP');
  assert.equal(packDeal(PACK, new Set()), null, 'no product that can be in it');
});

test('a pack is on sale from its first day to its last, both included', () => {
  assert.equal(packOnSale(WINDOW, '2026-11-16'), false);
  assert.equal(packOnSale(WINDOW, '2026-11-17'), true);
  assert.equal(packOnSale(WINDOW, '2026-11-23'), true, 'sold all of the last day');
  assert.equal(packOnSale(WINDOW, '2026-11-24'), false);
  assert.equal(packOnSale(PACK, '2030-01-01'), true, 'no days: always');
});

test('basket units go into packs highest price first; one of each product unless duplicates are allowed; the rest stay single', () => {
  const lines = [{ uid: 'a', qty: 2, unitMinor: 500 }, { uid: 'b', qty: 1, unitMinor: 900 }, { uid: 'c', qty: 1, unitMinor: 100 }];
  const pack = { pack_uid: 'P', size: 2, duplicates_allowed: false, eligible: [{ storefront_uid: 'a' }, { storefront_uid: 'b' }, { storefront_uid: 'c' }] };
  assert.deepEqual(packLines(lines, [pack]), [
    { from: 0, qty: 1, pack: { uid: 'P', instance: 1 } },
    { from: 0, qty: 1, pack: { uid: 'P', instance: 2 } },
    { from: 1, qty: 1, pack: { uid: 'P', instance: 1 } },
    { from: 2, qty: 1, pack: { uid: 'P', instance: 2 } },
  ]);
  assert.deepEqual(packLines([{ uid: 'a', qty: 5, unitMinor: 500 }], [{ ...pack, duplicates_allowed: true, max_per_item: 0 }]), [
    { from: 0, qty: 1 },
    { from: 0, qty: 2, pack: { uid: 'P', instance: 1 } },
    { from: 0, qty: 2, pack: { uid: 'P', instance: 2 } },
  ]);
  assert.deepEqual(packLines([{ uid: 'a', qty: 1, unitMinor: 500 }], [pack]), [{ from: 0, qty: 1 }], 'too few for a pack');
});

const feedWith = (pack: object) => [...FEED, { seq: 8, kind: 'pack', storefront_uid: 'PACK-3CANS', payload: pack }];

test('the catalogue carries the channel\'s Pack Offers as deals; another channel\'s or a deleted one is dropped', async () => {
  const cat = await make(fakeConnector({ feed: feedWith({ ...PACK, ...WINDOW }) }).fetchFn).catalogue();
  assert.deepEqual(cat.deals?.map((d) => [d.title, d.productUids, d.validTo]), [['Lime week', [LISTING], '2026-11-23']]);
  assert.deepEqual((await make(fakeConnector({ feed: feedWith({ ...PACK, channel: 'other-web' }) }).fetchFn).catalogue()).deals, []);
  const gone = [...feedWith(PACK), { seq: 9, kind: 'pack', storefront_uid: 'PACK-3CANS', payload: { pack_uid: 'PACK-3CANS', deleted: true } }];
  assert.deepEqual((await make(fakeConnector({ feed: gone }).fetchFn).catalogue()).deals, []);
});

test('a quote sends the units of a pack with its pack_uid and one pack_instance_id, only while the pack is on sale', async () => {
  const { calls, fetchFn } = fakeConnector({ feed: feedWith({ ...PACK, ...WINDOW }) });
  const b = make(fetchFn);
  await b.catalogue();
  const priced = await b.quoteCart({ cartId: 'c9', lines: [{ uid: LISTING, qty: 4 }], fulfilment: { id: 'pickup:p1', kind: 'pickup' }, currency: 'LKR', today: '2026-11-20' });
  const lines = calls.find((c) => c.method === 'quote_cart')!.body.lines;
  assert.deepEqual(lines, [
    { line_id: 'l1', storefront_uid: LISTING, qty: 1, pack_instance_id: null, pack_uid: null },
    { line_id: 'l2', storefront_uid: LISTING, qty: 3, pack_instance_id: 'c9-p1', pack_uid: 'PACK-3CANS' },
  ]);
  assert.deepEqual(priced.lines, [{ uid: LISTING, qty: 4, lineMinor: 160000 }], 'the basket line is every reply line for its product');

  await b.quoteCart({ cartId: 'c9', lines: [{ uid: LISTING, qty: 4 }], fulfilment: { id: 'pickup:p1', kind: 'pickup' }, currency: 'LKR', today: '2026-11-24' });
  const after = calls.filter((c) => c.method === 'quote_cart')[1]!.body.lines;
  assert.deepEqual(after, [{ line_id: 'l1', storefront_uid: LISTING, qty: 4, pack_instance_id: null, pack_uid: null }], 'ended: no pack');
});
