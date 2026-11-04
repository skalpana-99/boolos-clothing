import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sellables, type CatalogueItem } from '../src/core/backend.ts';
import { activeDeals, applyDeals, dealLines } from '../src/core/deals.ts';
import type { Deal } from '../src/contract.ts';
import { CONTACT, ctx, setup } from './helpers.ts';

// Every test cart measured on the approved design's /cart (behaviour.md §5.2), priced with the sample catalogue.
const catalogue = JSON.parse(readFileSync(new URL('../../../sample-data/catalogue.json', import.meta.url), 'utf8'));
const products: CatalogueItem[] = catalogue.products;
const deals: Deal[] = catalogue.deals;
const byUid = sellables(products);

/** The uid of a product's first variant with this pack size (the design's carts name products, not variants). */
function uidOf(handle: string, packSize = 1): string {
  const p = products.find((x) => x.handle === handle);
  assert.ok(p, `no product ${handle}`);
  const v = p.variants?.find((x) => (x.packSize ?? 1) === packSize && x.purchasable);
  assert.ok(v, `no ${packSize}-pack of ${handle}`);
  return v.uid;
}

const VEST_1290 = uidOf('co-classic-crew-vest');
const VEST_1490 = uidOf('co-ribbed-tank-vest');
const VEST_1390 = uidOf('co-v-neck-vest');
const VEST_1890 = uidOf('co-active-gym-vest');
const VEST_3PACK_3290 = uidOf('co-classic-crew-vest', 3);
const VEST_CHANGE_PACK_5290 = uidOf('vest-change-pack', 5);
const SOCK_590 = uidOf('co-everyday-crew-socks');
const SOCK_490 = uidOf('co-ankle-socks');
const SOCK_550 = uidOf('co-no-show-socks');
const UNDERWEAR_2790 = uidOf('xyxx-modal-trunk');
const UNDERWEAR_2490 = uidOf('xyxx-cotton-brief');

const VESTS = 'Vests · Buy 2 for LKR 2,290';
const SOCKS = 'Socks · Buy 2 for LKR 890';
const UNDERWEAR = 'Underwear · Buy 2 for LKR 4,490';

const lkr = (n: number) => n * 100;
type Row = { name: string; lines: [string, number][]; items: number; discounts: [string, number][]; total: number; nudges?: string[] };

const ROWS: Row[] = [
  { name: '2 vests (1,290 + 1,490)', lines: [[VEST_1290, 1], [VEST_1490, 1]], items: 2780, discounts: [[VESTS, 490]], total: 2290, nudges: [] },
  { name: '3 socks (590, 490, 550)', lines: [[SOCK_590, 1], [SOCK_490, 1], [SOCK_550, 1]], items: 1630, discounts: [[SOCKS, 250]], total: 1380, nudges: ['socks-2-for'] },
  { name: '2 underwear (2,790 + 2,490)', lines: [[UNDERWEAR_2790, 1], [UNDERWEAR_2490, 1]], items: 5280, discounts: [[UNDERWEAR, 790]], total: 4490, nudges: [] },
  {
    name: 'mix: 2 vests + 3 socks + 2 underwear',
    lines: [[VEST_1290, 1], [VEST_1490, 1], [SOCK_590, 1], [SOCK_490, 1], [SOCK_550, 1], [UNDERWEAR_2790, 1], [UNDERWEAR_2490, 1]],
    items: 9690,
    discounts: [[UNDERWEAR, 790], [VESTS, 490], [SOCKS, 250]],
    total: 8160,
  },
  // The design showed nudges for Vests and Socks only here; the rule (one per deal with a leftover) gives Underwear too.
  { name: '1 vest + 1 sock + 1 underwear', lines: [[VEST_1290, 1], [SOCK_590, 1], [UNDERWEAR_2790, 1]], items: 4670, discounts: [], total: 4670, nudges: ['underwear-2-for', 'vests-2-for', 'socks-2-for'] },
  { name: '1 vest + 1 sock', lines: [[VEST_1290, 1], [SOCK_590, 1]], items: 1880, discounts: [], total: 1880, nudges: ['vests-2-for', 'socks-2-for'] },
  { name: '4 vests (1,290 / 1,490 / 1,390 / 1,890)', lines: [[VEST_1290, 1], [VEST_1490, 1], [VEST_1390, 1], [VEST_1890, 1]], items: 6060, discounts: [[VESTS, 1480]], total: 4580, nudges: [] },
  { name: '1 vest, qty 2', lines: [[VEST_1290, 2]], items: 2580, discounts: [[VESTS, 290]], total: 2290, nudges: [] },
  { name: '5 socks (590 x3 + 490 x2)', lines: [[SOCK_590, 3], [SOCK_490, 2]], items: 2750, discounts: [[SOCKS, 480]], total: 2270, nudges: ['socks-2-for'] },
  { name: 'Vest Change Pack + 1 vest', lines: [[VEST_CHANGE_PACK_5290, 1], [VEST_1290, 1]], items: 6580, discounts: [], total: 6580, nudges: ['vests-2-for'] },
  { name: '2 vests + Vest Change Pack', lines: [[VEST_1290, 1], [VEST_1490, 1], [VEST_CHANGE_PACK_5290, 1]], items: 8070, discounts: [[VESTS, 490]], total: 7580, nudges: [] },
  { name: '2 vests (qty) + 3-pack vest', lines: [[VEST_1290, 2], [VEST_3PACK_3290, 1]], items: 5870, discounts: [[VESTS, 290]], total: 5580, nudges: [] },
  { name: 'single vest qty 12', lines: [[VEST_1290, 12]], items: 15480, discounts: [[VESTS, 1740]], total: 13740, nudges: [] },
];

for (const row of ROWS) {
  test(`deal maths: ${row.name}`, () => {
    const lines = dealLines(row.lines.map(([uid, qty]) => ({ uid, qty })), byUid);
    const items = lines.reduce((n, l) => n + l.unitMinor * l.qty, 0);
    const r = applyDeals(lines, deals);
    assert.equal(items, lkr(row.items), 'items total');
    assert.deepEqual(
      r.discounts.map((d) => [d.title, d.amountMinor]),
      row.discounts.map(([t, a]) => [t, lkr(a)]),
      'discount lines',
    );
    assert.equal(items - r.discountMinor, lkr(row.total), 'total');
    if (row.nudges) assert.deepEqual(r.nudges.map((n) => n.dealId), row.nudges, 'nudges');
  });
}

test('deal maths: the bundle price caps a pair, with no floor (2 x 9,999 under a vest)', () => {
  const r = applyDeals([{ uid: 'x', productUid: deals.find((d) => d.id === 'vests-2-for')!.productUids[0], packSize: 1, unitMinor: lkr(9999), qty: 2 }], deals);
  assert.equal(r.discountMinor, lkr(17708));
});

test('a nudge carries the deal data, not words', () => {
  const r = applyDeals(dealLines([{ uid: VEST_1290, qty: 3 }], byUid), deals);
  assert.deepEqual(r.nudges, [{ dealId: 'vests-2-for', title: 'Vests', quantity: 2, priceMinor: lkr(2290), missing: 1 }]);
});

test('deals outside their dates do not apply', () => {
  assert.equal(activeDeals(deals, '2026-10-19').length, 0);
  assert.equal(activeDeals(deals, '2026-11-02').length, 4);
  assert.equal(activeDeals(deals, '2027-01-01').length, 0);
});

test('the basket shows the deal and the checkout quote charges it (mock backend)', async () => {
  const { ports } = setup({ catalogue, start: new Date('2026-11-02T10:00:00Z') });
  const c = ctx();
  await ports.addToCart(c, { handle: 'co-classic-crew-vest', variant: VEST_1290, qty: 1 });
  let cart = await ports.addToCart(c, { handle: 'co-ribbed-tank-vest', variant: VEST_1490, qty: 1 });
  assert.equal(cart.subtotalMinor, lkr(2780));
  assert.deepEqual(cart.discounts, [{ dealId: 'vests-2-for', title: VESTS, amountMinor: lkr(490) }]);
  assert.equal(cart.discountMinor, lkr(490));
  assert.equal(cart.totalMinor, lkr(2290));
  assert.deepEqual(cart.nudges, []);

  cart = await ports.addToCart(c, { handle: 'co-v-neck-vest', variant: VEST_1390, qty: 1 });
  assert.deepEqual(cart.nudges?.map((n) => n.missing), [1]);

  const option = (await ports.getDeliveryOptions(c)).find((o) => o.kind === 'delivery')!;
  await ports.setContact(c, CONTACT);
  await ports.setFulfilment(c, { optionId: option.id });
  const quote = await ports.quoteCheckout(c);
  // 1,490 + 1,390 -> 2,290 saves 590; the 1,290 vest pays full price.
  assert.equal(quote.subtotalMinor, lkr(4170));
  assert.equal(quote.discountMinor, lkr(590));
  assert.equal(quote.totalMinor, lkr(4170 - 590) + option.feeMinor);

  const started = await ports.startPayment(c, { quoteId: quote.quoteId, returnUrl: 'http://127.0.0.1:4321/checkout/return' });
  assert.equal(started.order.discountMinor, lkr(590));
  assert.equal(started.order.deliveryMinor, option.feeMinor);
});

test('a unit joins at most one deal: overlapping deals never count it twice (list order decides)', () => {
  const deal = (id: string, priceMinor: number) => ({ id, kind: 'bundle' as const, title: id, headline: '', description: '', quantity: 2, priceMinor, productUids: ['p'], validFrom: null, validTo: null });
  const lines = [{ uid: 'v', productUid: 'p', packSize: 1, unitMinor: 100000, qty: 2 }];
  // Two "any 2 for 1,500" deals on the same product: 2 x 1,000 = 2,000, so the saving is 500 once, not 1,000.
  const r = applyDeals(lines, [deal('first', 150000), deal('second', 150000)]);
  assert.equal(r.discountMinor, 50000);
  assert.deepEqual(r.discounts.map((d) => d.dealId), ['first']);
  // Five units: the first deal makes two pairs; only the fifth unit is left, too few for the second deal.
  const five = applyDeals([{ ...lines[0], qty: 5 }], [deal('first', 150000), deal('second', 180000)]);
  assert.deepEqual(five.discounts.map((d) => [d.dealId, d.amountMinor]), [['first', 100000]]);
  assert.deepEqual(five.nudges.map((n) => [n.dealId, n.missing]), [['first', 1], ['second', 1]]);
});
