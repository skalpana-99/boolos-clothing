import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PortsError } from '../src/contract.ts';
import { variantUid } from '../src/storefront/backend.ts';
import { blob, FEED, fakeConnector, LISTING, make, MERCHANT, mint, SHIRT } from './storefront-fake.ts';

/*
 * The storefront_connector adapter against a fake connector (storefront-fake.ts). The feed sync job is
 * storefront-sync.test.ts; the live run against a local ERPNext is storefront-live.test.ts.
 */

test('the catalogue is the feed folded, priced by price_projection, banded by stock_sweep, with sizes from variant_sweep', async () => {
  const { calls, fetchFn } = fakeConnector();
  const cat = await make(fetchFn).catalogue();
  assert.deepEqual(cat.products.map((p) => p.handle).sort(), ['lime-can', 'oxford'], 'a deleted listing is gone');
  const can = cat.products.find((p) => p.handle === 'lime-can')!;
  assert.equal(can.priceMinor, 40000, "ERPNext's own price, not the list price");
  assert.equal(can.compareAtMinor, 42000);
  assert.equal(can.availability, 'low');
  assert.deepEqual(can.collections, ['cans']);
  const shirt = cat.products.find((p) => p.handle === 'oxford')!;
  assert.deepEqual(shirt.options?.map((o) => o.name), ['Size', 'Fit']);
  assert.equal(shirt.variants?.length, 2);
  const s = shirt.variants!.find((v) => v.sku === 'TST-OXFORD-S-SLIM')!;
  assert.equal(s.uid, variantUid(SHIRT, 'TST-OXFORD-S-SLIM'));
  assert.deepEqual(s.options, { Size: 'S', Fit: 'Slim' });
  assert.equal(s.priceMinor, 600000);
  assert.equal(s.availability, 'out');
  assert.equal(shirt.priceMinor, 600000, 'the lowest size price');
  assert.deepEqual(cat.collections, [{ handle: 'cans', title: 'Cans', description: '', productUids: [LISTING] }]);
  for (const c of calls) assert.equal(c.scope, 'platform-read', `${c.method} reads with the read key`);
});

test('a listing with sizes takes its stock from its sizes when the feed has no listing-level row', async () => {
  const { fetchFn } = fakeConnector({ noTemplateStock: true });
  const shirt = (await make(fetchFn).catalogue()).products.find((p) => p.handle === 'oxford')!;
  assert.equal(shirt.availability, 'in_stock', 'M / Slim is in stock, so the shirt is');
  assert.equal(shirt.sellableQty, 4);
});

test('the feed is read again from where it stopped', async () => {
  const { calls, fetchFn } = fakeConnector();
  const b = make(fetchFn);
  await b.catalogue();
  await b.deliveryOptions();
  const feeds = calls.filter((c) => c.method === 'feed_changes').map((c) => c.body.since_seq);
  assert.deepEqual(feeds, [0, FEED.length]);
});

test("delivery choices come from the channel's settings", async () => {
  const { fetchFn } = fakeConnector();
  const b = make(fetchFn);
  assert.deepEqual(await b.deliveryOptions(), [
    { id: 'zone:z1', kind: 'delivery', label: 'Colombo and Gampaha', feeMinor: 35000, etaDays: 2, areas: ['Colombo', 'Gampaha'] },
    { id: 'pickup:p1', kind: 'pickup', label: 'Counter', feeMinor: 0, etaDays: null, areas: [] },
  ]);
});

test('a quote is signed with the quote key; a size names its template and its item code', async () => {
  const { calls, fetchFn } = fakeConnector();
  const b = make(fetchFn);
  const opts = await b.deliveryOptions();
  const q = await b.quoteCart({ cartId: 'c1', lines: [{ uid: variantUid(SHIRT, 'TST-OXFORD-M-SLIM'), qty: 2 }], fulfilment: opts[0], currency: 'LKR' });
  const sent = calls.find((c) => c.method === 'quote_cart')!;
  assert.equal(sent.scope, 'platform-quote');
  assert.deepEqual(sent.body.lines[0], { line_id: 'l1', storefront_uid: SHIRT, qty: 2, pack_instance_id: null, pack_uid: null, variant: 'TST-OXFORD-M-SLIM' });
  assert.deepEqual(sent.body.fulfilment, { method: 'delivery', district: 'Colombo' });
  assert.equal(q.totalMinor, 115000);
  assert.equal(q.deliveryMinor, 35000);
  assert.equal(q.subtotalMinor, 80000);
  assert.equal(q.taxMinor, 1234);
});

test('an order is signed with the orders key and carries the uid, number, payment and the district shipped to', async () => {
  const { calls, fetchFn } = fakeConnector();
  const b = make(fetchFn);
  await b.deliveryOptions();
  const order = {
    orderId: '019a4d5e-0000-7000-8000-000000000001', number: 'CO-10001', cartId: 'c1', lines: [{ uid: LISTING, qty: 1 }],
    quote: { quoteId: 'q', totalMinor: 75000, currency: 'LKR' },
    payment: { reference: 'abcdef0123456789abcd', transactionId: 't1', amountMinor: 75000, paidOn: '2026-11-03' },
    shopper: { email: 'a@example.com', phone: '+94770000000', firstName: 'A', lastName: 'B' },
    fulfilment: { optionId: 'zone:z1', kind: 'delivery' as const },
    shipTo: { line1: '1 Lane', line2: '', city: 'Negombo', postcode: '', area: 'Gampaha' }, note: 'Ring twice',
    billTo: { line1: '12 Lake Road', line2: '', city: 'Colombo 5', postcode: '00500', area: '' },
  };
  assert.deepEqual(await b.placeOrder(order), { erpRef: 'SAL-ORD-1', replay: false });
  assert.deepEqual(await b.placeOrder(order), { erpRef: 'SAL-ORD-1', replay: true }, 'a repeat is the same order');
  const sent = calls.find((c) => c.method === 'place_order')!;
  assert.equal(sent.scope, 'platform-orders');
  assert.equal(sent.body.storefront_uid, '019a4d5e-0000-7000-8000-000000000001');
  assert.equal(sent.body.order_number, 'CO-10001');
  assert.equal(sent.body.cart.fulfilment.district, 'Gampaha');
  assert.equal(sent.body.payment.gateway_ref, 'abcdef0123456789abcd');
  assert.equal(sent.body.order_note, 'Ring twice');
  // Both addresses in the connector's words, with the shopper's name and phone.
  assert.deepEqual(sent.body.bill_to, { name: 'A B', phone: '+94770000000', line1: '12 Lake Road', line2: '', city: 'Colombo 5', postal_code: '00500' });
  assert.deepEqual(sent.body.cart.fulfilment.ship_to, { name: 'A B', phone: '+94770000000', line1: '1 Lane', line2: '', city: 'Negombo', postal_code: '', district: 'Gampaha' });
});

test('a customer sync goes to customer_apply with the writeback key, as an account', async () => {
  const { calls, fetchFn } = fakeConnector();
  const r = await make(fetchFn).upsertCustomer!({ customerId: '3b6167b5-6e6f-4980-b724-53127540085e', revision: 4, editedAt: null, name: 'Ann Perera Silva', email: 'a@example.com', phone: '+94770000000', emailVerified: false, addresses: [] });
  assert.equal(r.erpRef, 'CUST-REF-1');
  const sent = calls.find((c) => c.method === 'customer_apply')!;
  assert.equal(sent.scope, 'platform-writeback');
  assert.deepEqual(sent.body.shoppers[0].shopper, { ref: '3b6167b5-6e6f-4980-b724-53127540085e', email: 'a@example.com', phone: '+94770000000', first_name: 'Ann', last_name: 'Perera Silva', account: true });
  // An empty address book is sent as [] (the ERP empties it); no edit time when none was kept.
  assert.deepEqual(sent.body.shoppers[0].addresses, []);
  assert.equal(sent.body.shoppers[0].revision, 4);
  assert.equal('edited_at' in sent.body.shoppers[0], false);
});

test('the customer sync sends the revision, when it was edited and the whole address book with its roles', async () => {
  const { calls, fetchFn } = fakeConnector();
  await make(fetchFn).upsertCustomer!({
    customerId: '3b6167b5-6e6f-4980-b724-53127540085e', revision: 7, editedAt: '2026-11-03T05:10:00.000Z', name: 'Ann Perera',
    email: 'a@example.com', phone: '+94770000000', emailVerified: true,
    addresses: [
      { id: 'a1', label: 'Home', name: 'Ann Perera', line1: '12 Galle Road', line2: '', city: 'Colombo 3', district: 'Colombo', phone: '+94770000000', isDefault: true, defaultShipping: true, defaultBilling: false },
      { id: 'a2', label: null, name: 'Ann Perera', line1: '5 Main Street', line2: 'Flat 2', city: 'Kandy', district: 'Kandy', phone: '+94712223333', isDefault: false, defaultShipping: false, defaultBilling: true },
    ],
  });
  const item = calls.find((c) => c.method === 'customer_apply')!.body.shoppers[0];
  assert.equal(item.kind, 'update');
  assert.equal(item.message_id, '3b6167b5-6e6f-4980-b724-53127540085e:7');
  assert.equal(item.revision, 7);
  assert.equal(item.edited_at, '2026-11-03T05:10:00.000Z');
  assert.deepEqual(item.addresses, [
    { id: 'a1', name: 'Ann Perera', line1: '12 Galle Road', line2: '', city: 'Colombo 3', district: 'Colombo', postcode: '', phone: '+94770000000', default_billing: false, default_shipping: true },
    { id: 'a2', name: 'Ann Perera', line1: '5 Main Street', line2: 'Flat 2', city: 'Kandy', district: 'Kandy', postcode: '', phone: '+94712223333', default_billing: true, default_shipping: false },
  ]);
});

const refused = (err: unknown) => err instanceof PortsError && err.reason === 'erp_refused';

test('an unsigned reply, a reply to another request and a reply signed by another key are never read', async () => {
  for (const tamper of ['unsigned', 'nonce', 'wrong_key'] as const) {
    const { fetchFn } = fakeConnector({ tamper });
    await assert.rejects(make(fetchFn).catalogue(), refused, tamper);
  }
});

test('the key blob is checked: no connector key, a connector private key, or another merchant are refused', () => {
  const { fetchFn } = fakeConnector();
  const noConnector = JSON.parse(blob());
  delete noConnector['dose.connector.t1'];
  assert.throws(() => make(fetchFn, JSON.stringify(noConnector)), /no connector key/);
  assert.throws(() => make(fetchFn, blob({ 'dose.connector.t2': { merchant: MERCHANT, scope: 'connector', ...mint() } })), /PRIVATE key/);
  assert.throws(() => make(fetchFn, blob({ 'other.platform-read.t1': { merchant: 'other', scope: 'platform-read', ...mint() } })), /not dose/);
});

test('discounts show slashed: the was price is the higher of compare-at and the price before a pricing rule, only above today', async () => {
  const prices = {
    prices: [
      // A pricing rule takes 20% off: list 50,000, today 40,000, no compare-at price -> was 50,000.
      { storefront_uid: LISTING, display_price_minor: 40000, price_list_rate_minor: 50000, compare_at_price_minor: null, purchasable: true },
      // A stale compare-at price below today's -> no was price.
      { storefront_uid: SHIRT, display_price_minor: 620000, price_list_rate_minor: 620000, compare_at_price_minor: 500000, purchasable: true },
    ],
    variant_prices: [
      // One size on sale (a dated price, the normal one on the compare-at list), one at full price.
      { item_code: 'TST-OXFORD-S-SLIM', display_price_minor: 500000, price_list_rate_minor: 500000, compare_at_price_minor: 620000 },
      { item_code: 'TST-OXFORD-M-SLIM', display_price_minor: 620000, price_list_rate_minor: 620000, compare_at_price_minor: null },
    ],
  };
  const { fetchFn } = fakeConnector({ prices });
  const cat = await make(fetchFn).catalogue();
  const can = cat.products.find((p) => p.handle === 'lime-can')!;
  assert.deepEqual([can.priceMinor, can.compareAtMinor], [40000, 50000], 'a pricing-rule discount shows slashed');
  const shirt = cat.products.find((p) => p.handle === 'oxford')!;
  const s = shirt.variants!.find((v) => v.sku === 'TST-OXFORD-S-SLIM')!;
  const m = shirt.variants!.find((v) => v.sku === 'TST-OXFORD-M-SLIM')!;
  assert.deepEqual([s.priceMinor, s.compareAtMinor], [500000, 620000], 'the size on sale shows its was price');
  assert.deepEqual([m.priceMinor, m.compareAtMinor], [620000, null], 'full price shows no slash');
  assert.deepEqual([shirt.priceMinor, shirt.compareAtMinor], [500000, 620000], 'the product is "from" its cheapest size, with that size\'s was price');
});
