import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup } from './helpers.ts';

// A sample innerwear catalogue (37 products with colour/size/pack variants, a sale and deals) as test data.
const catalogue = JSON.parse(readFileSync(new URL('./fixtures/multibuy-catalogue.json', import.meta.url), 'utf8'));
const handles = (r: { products: { handle: string }[] }) => r.products.map((p) => p.handle);

test('a collection lists its products with filter values from that collection', async () => {
  const { ports } = setup({ catalogue });
  const vests = await ports.browse({ collection: 'vests' });
  assert.equal(vests.total, 8);
  assert.deepEqual(vests.facets.sizes, ['S', 'M', 'L', 'XL', 'XXL']);
  assert.ok(vests.facets.colours.some((c) => c.value === 'Grey melange' && c.swatch));
  assert.equal(handles(vests).at(-1), 'co-thermal-vest'); // sold out comes last
});

test('filters: size and colour only match options in stock; price band; reduced only', async () => {
  const { ports } = setup({ catalogue });
  assert.equal((await ports.browse({ collection: 'vests', size: ['S'] })).total, 7); // thermal vest is sold out
  assert.equal((await ports.browse({ collection: 'vests', minPriceMinor: 500000 })).total, 1);
  assert.deepEqual(handles(await ports.browse({ collection: 'vests', onSale: true })), ['vest-change-pack']);
  assert.equal((await ports.browse({ collection: 'vests', size: ['S', 'M'], colour: ['Black'], onSale: true })).total, 0);
  const all = await ports.browse({});
  const inStock = await ports.browse({ inStock: true });
  assert.ok(all.products.some((p) => p.availability === 'out' || !p.purchasable), 'the sample has a sold-out product');
  assert.ok(inStock.total > 0 && inStock.products.every((p) => p.purchasable && p.availability !== 'out'), 'in stock only hides sold-out products');
});

test('sorts by price and discount; search matches whole words', async () => {
  const { ports } = setup({ catalogue });
  const asc = await ports.browse({ collection: 'vests', sort: 'price-asc' });
  const prices = asc.products.filter((p) => p.availability !== 'out').map((p) => p.priceMinor);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  const sale = await ports.browse({ collection: 'sale', sort: 'discount', minDiscountPercent: 40 });
  assert.ok(sale.total > 0);
  assert.equal((await ports.browse({ q: 'soc' })).total, 0);
  assert.ok((await ports.browse({ q: 'socks' })).total >= 7);
  assert.ok((await ports.browse({ q: 'XYXX' })).products.every((p) => p.vendor === 'XYXX'));
});

test('deals running today', async () => {
  const { ports } = setup({ catalogue, start: new Date('2026-11-02T10:00:00Z') });
  const deals = await ports.getDeals();
  assert.equal(deals.length, 4);
  assert.equal(deals.find((d) => d.id === 'vests-2-for')?.priceMinor, 229000);
  const { ports: late } = setup({ catalogue, start: new Date('2027-01-05T10:00:00Z') });
  assert.equal((await late.getDeals()).length, 0);
});

test("an ERP promotion's badge shows until its last day, on the shop's calendar", async () => {
  const withLabel = (validTo: string | null) => ({ ...catalogue, products: catalogue.products.map((p: any, i: number) => (i === 0 ? { ...p, dealLabel: { text: '2 FOR LKR 2,290', validTo } } : p)) });
  const first = catalogue.products[0].handle;
  // setup's clock is 28 Oct 2026, 10:00 UTC (15:30 in Colombo).
  assert.equal((await setup({ catalogue: withLabel('2026-10-28') }).ports.getProduct(first))?.dealLabel?.text, '2 FOR LKR 2,290', 'its last day still shows');
  assert.equal((await setup({ catalogue: withLabel('2026-10-27') }).ports.getProduct(first))?.dealLabel, null, 'gone the day after');
  assert.equal((await setup({ catalogue: withLabel(null) }).ports.getProduct(first))?.dealLabel?.text, '2 FOR LKR 2,290', 'no end day');
});
