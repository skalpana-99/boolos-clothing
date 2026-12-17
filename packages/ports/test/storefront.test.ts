import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PortsError } from '../src/contract.ts';
import { minor, variantUid } from '../src/storefront/backend.ts';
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

test('a product in the "men" or "women" Web Collection gets that tag (the Men / Women filter); brand is read when sent', async () => {
  const feed = FEED.map((c) => (c.payload?.handle === 'lime-can' ? { ...c, payload: { ...c.payload, brand: 'CO', collections: [{ handle: 'women' }, { handle: 'cans' }] } } : c));
  const can = (await make(fakeConnector({ feed }).fetchFn).catalogue()).products.find((p) => p.handle === 'lime-can')!;
  assert.deepEqual(can.tags, ['women']);
  assert.equal(can.vendor, 'CO');
  const shirt = (await make(fakeConnector().fetchFn).catalogue()).products.find((p) => p.handle === 'oxford')!;
  assert.deepEqual(shirt.tags, []);
  assert.equal(shirt.vendor, null);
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
    orderId: '019a4d5e-0000-7000-8000-000000000001', number: 'CO-10001', cartId: 'c1', lines: [{ uid: LISTING, qty: 1, displayTitle: 'Everyday Hero vest' }],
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
  assert.equal(sent.body.payment.gateway, 'payments_lk');
  assert.equal(sent.body.payment.gateway_ref, 'abcdef0123456789abcd');
  assert.equal(sent.body.order_note, 'Ring twice');
  // The shop's own name is not sent: the connector puts the ERP Web Listing's title on the line (web_title, PR #135).
  assert.equal('display_title' in sent.body.cart.lines[0], false);
  assert.equal('web_title' in sent.body.cart.lines[0], false);
  assert.equal(sent.body.payment.paid_on, '2026-11-03', 'a plain day');
  // The billing address as billing.py takes it: top level, outside the cart (so outside the digest), no district.
  assert.deepEqual(sent.body.billing, { name: 'A B', line1: '12 Lake Road', line2: '', city: 'Colombo 5', postal_code: '00500', phone: '+94770000000' });
  assert.equal('bill_to' in sent.body, false);
  assert.equal('billing' in sent.body.cart, false);
  assert.deepEqual(sent.body.cart.fulfilment.ship_to, { name: 'A B', phone: '+94770000000', line1: '1 Lane', line2: '', city: 'Negombo', postal_code: '', district: 'Gampaha' });
});

test('a customer sync goes to customer_apply with the writeback key, as an account', async () => {
  const { calls, fetchFn } = fakeConnector();
  const r = await make(fetchFn).upsertCustomer!({ customerId: '3b6167b5-6e6f-4980-b724-53127540085e', revision: 4, editedAt: null, name: 'Ann Perera Silva', email: 'a@example.com', phone: '+94770000000', emailVerified: false, addresses: [] });
  assert.equal(r.erpRef, 'CUST-REF-1');
  const sent = calls.find((c) => c.method === 'customer_apply')!;
  assert.equal(sent.scope, 'platform-writeback');
  assert.deepEqual(sent.body.shoppers[0].shopper, { ref: '3b6167b5-6e6f-4980-b724-53127540085e', email: 'a@example.com', phone: '+94770000000', first_name: 'Ann', last_name: 'Perera Silva', account: true });
  // Connector 0.3.0 does not list customer_addresses: the profile goes alone, with no address book; no edit time when none was kept.
  assert.equal(sent.body.shoppers.length, 1);
  assert.equal('addresses' in sent.body.shoppers[0], false);
  assert.equal(sent.body.shoppers[0].revision, 4);
  assert.equal('edited_at' in sent.body.shoppers[0], false);
});

const BOOK = [
  { id: '7d0c1c39-1f3b-4b8e-9d1a-0a1b2c3d4e5f', label: 'Home', name: 'Ann Perera', line1: '12 Galle Road', line2: '', city: 'Colombo 3', district: 'Colombo', phone: '+94770000000', isDefault: true, defaultShipping: true, defaultBilling: false },
  { id: '0f9e8d7c-6b5a-4c3d-8e2f-1a2b3c4d5e6f', label: null, name: 'Ann Perera', line1: '5 Main Street', line2: 'Flat 2', city: 'Kandy', district: 'Kandy', phone: '+94712223333', isDefault: false, defaultShipping: false, defaultBilling: true },
];
const ANN = { customerId: '3b6167b5-6e6f-4980-b724-53127540085e', revision: 7, editedAt: '2026-11-03T05:10:00.000Z', name: 'Ann Perera', email: 'a@example.com', phone: '+94770000000', emailVerified: true, addresses: BOOK };

test('the customer sync sends the revision and when it was edited', async () => {
  const { calls, fetchFn } = fakeConnector();
  await make(fetchFn).upsertCustomer!(ANN);
  const item = calls.find((c) => c.method === 'customer_apply')!.body.shoppers[0];
  assert.equal(item.kind, 'update');
  assert.equal(item.message_id, '3b6167b5-6e6f-4980-b724-53127540085e:7');
  assert.equal(item.revision, 7);
  assert.equal(item.edited_at, '2026-11-03T05:10:00.000Z');
});

test('a site that lists customer_addresses gets the whole address book as its own `addresses` item (PR #135 shape)', async () => {
  const { calls, fetchFn } = fakeConnector({ capabilities: ['customer_addresses'] });
  const b = make(fetchFn);
  await b.upsertCustomer!(ANN);
  const [update, book] = calls.find((c) => c.method === 'customer_apply')!.body.shoppers;
  assert.equal(update.kind, 'update');
  assert.equal('addresses' in update, false);
  assert.equal(book.kind, 'addresses');
  assert.equal(book.message_id, '3b6167b5-6e6f-4980-b724-53127540085e:7:addresses');
  assert.equal(book.channel, 'dose-web');
  assert.deepEqual(book.shopper, update.shopper);
  assert.deepEqual(book.addresses, [
    { ref: '7d0c1c39-1f3b-4b8e-9d1a-0a1b2c3d4e5f', type: 'delivery', default: true, name: 'Ann Perera', phone: '+94770000000', line1: '12 Galle Road', line2: null, city: 'Colombo 3', district: 'Colombo', postal_code: null },
    { ref: '0f9e8d7c-6b5a-4c3d-8e2f-1a2b3c4d5e6f', type: 'delivery', default: false, name: 'Ann Perera', phone: '+94712223333', line1: '5 Main Street', line2: 'Flat 2', city: 'Kandy', district: 'Kandy', postal_code: null },
  ]);
  // An emptied book is sent as [] (the ERP deletes its copies); the capability is asked once, not per sync.
  await b.upsertCustomer!({ ...ANN, revision: 8, addresses: [] });
  assert.deepEqual(calls.filter((c) => c.method === 'customer_apply')[1]!.body.shoppers[1].addresses, []);
  assert.equal(calls.filter((c) => c.method === 'health_readiness').length, 1);
  assert.equal(calls.find((c) => c.method === 'health_readiness')!.scope, 'platform-read');
});

const refused = (err: unknown) => err instanceof PortsError && err.reason === 'erp_refused';
const retryable = (err: unknown) => err instanceof PortsError && err.reason === 'erp_unreachable';

test('an unsigned reply, a reply to another request and a reply signed by another key are never read (and tried again later)', async () => {
  for (const tamper of ['unsigned', 'nonce', 'wrong_key'] as const) {
    const { fetchFn } = fakeConnector({ tamper });
    await assert.rejects(make(fetchFn).catalogue(), retryable, tamper);
  }
});

const ORDER = {
  orderId: '019a4d5e-0000-7000-8000-000000000002', number: 'CO-10002', cartId: 'c2', lines: [{ uid: LISTING, qty: 1 }],
  quote: { quoteId: 'q', totalMinor: 75000, currency: 'LKR' },
  payment: { reference: 'abcdef0123456789abce', transactionId: 't2', amountMinor: 75000, paidOn: '2026-11-03' },
  shopper: { email: 'a@example.com', phone: '+94770000000', firstName: 'A', lastName: 'B' },
  fulfilment: { optionId: 'pickup:p1', kind: 'pickup' as const }, shipTo: null, billTo: null, note: '',
};

test('a login wall, a rate limit or a proxy timeout on place_order is tried again; only a signed refusal is final', async () => {
  for (const failStatus of [401, 403, 408, 429, 400]) {
    await assert.rejects(make(fakeConnector({ failStatus }).fetchFn).placeOrder(ORDER), retryable, String(failStatus));
  }
  await assert.rejects(make(fakeConnector({ refuse: 'place_order' }).fetchFn).placeOrder(ORDER), refused);
});

test('place_order has its own, longer time limit', async () => {
  const { fetchFn } = fakeConnector({ delayMs: 150, delayOnly: ['place_order', 'payment_status'] });
  const b = make(fetchFn, blob(), { timeoutMs: 50, placeOrderTimeoutMs: 2_000 });
  await assert.rejects(b.paymentStatus('ref'), retryable, 'other calls keep the short limit');
  assert.equal((await b.placeOrder(ORDER)).erpRef, 'SAL-ORD-1');
});

test('ERP money must be whole, non-negative minor units: anything else is refused, never rounded', async () => {
  assert.equal(minor(150), 150);
  assert.equal(minor('150'), 150);
  for (const bad of [1.5, -1, Number.MAX_SAFE_INTEGER + 2, NaN, '', 'abc', null, undefined, {}]) assert.throws(() => minor(bad), refused, String(bad));
  const quote = { ok: true, currency: 'LKR', lines: [{ storefront_uid: LISTING, qty: 1, amount_minor: 400.5 }], grand_total_minor: 75000, fulfilment: { fee_minor: 35000 } };
  const b = make(fakeConnector({ answers: { quote_cart: quote } }).fetchFn);
  const opts = await b.deliveryOptions();
  await assert.rejects(b.quoteCart({ cartId: 'c1', lines: [{ uid: LISTING, qty: 1 }], fulfilment: opts[0], currency: 'LKR' }), refused);
  const paid = make(fakeConnector({ answers: { payment_status: { ok: true, status: 'paid', verified: true, amount_minor: -75000, currency: 'LKR' } } }).fetchFn);
  await assert.rejects(paid.paymentStatus('ref'), refused);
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

// ------------------------------------------------------------------ deal labels (DL-498) and the All products order (DL-502)

const pricesWith = (deal?: unknown, extra: Record<string, unknown> = {}) => ({
  prices: [{ storefront_uid: LISTING, display_price_minor: 40000, purchasable: true, ...(deal ? { deal } : {}) }, { storefront_uid: SHIRT, display_price_minor: 620000, purchasable: true }],
  variant_prices: [],
  ...extra,
});

test("deal labels: the ERP's promotion name becomes the product's badge when the site turns it on", async () => {
  const deal = { label: '2 FOR LKR 2,290', rule: 'PRLE-0001', promotional_scheme: 'Vest pair', valid_upto: '2026-12-31' };
  const on = await make(fakeConnector({ prices: pricesWith(deal) }).fetchFn, blob(), { dealLabels: true }).catalogue();
  assert.deepEqual(on.products.find((p) => p.handle === 'lime-can')!.dealLabel, { text: '2 FOR LKR 2,290', validTo: '2026-12-31' });
  assert.equal(on.products.find((p) => p.handle === 'oxford')!.dealLabel, undefined, 'no promotion, no badge');

  const off = await make(fakeConnector({ prices: pricesWith(deal) }).fetchFn).catalogue();
  assert.equal(off.products.find((p) => p.handle === 'lime-can')!.dealLabel, undefined, 'off unless erp.dealLabels');

  const noEnd = await make(fakeConnector({ prices: pricesWith({ label: 'Weekend deal', rule: 'PRLE-2' }) }).fetchFn, blob(), { dealLabels: true }).catalogue();
  assert.deepEqual(noEnd.products.find((p) => p.handle === 'lime-can')!.dealLabel, { text: 'Weekend deal', validTo: null });
});

test('deal labels: none when the connector sends no deal (0.3.0) or its read failed (deal_labels_failed); a stale badge goes', async () => {
  const absent = await make(fakeConnector({ prices: pricesWith() }).fetchFn, blob(), { dealLabels: true }).catalogue();
  assert.ok(absent.products.every((p) => !p.dealLabel));

  const answers: Record<string, unknown> = { price_projection: { ok: true, ...pricesWith({ label: 'Vest deal', rule: 'R1' }) } };
  const b = make(fakeConnector({ answers }).fetchFn, blob(), { dealLabels: true });
  assert.equal((await b.catalogue()).products.find((p) => p.handle === 'lime-can')!.dealLabel?.text, 'Vest deal');
  answers.price_projection = { ok: true, ...pricesWith(undefined, { deal_labels_failed: 'OperationalError' }) };
  assert.equal((await b.catalogue()).products.find((p) => p.handle === 'lime-can')!.dealLabel, undefined, 'the next sweep without deals clears it');
});

test('the All products order (all_order): every product, the ERP order first, the rest after; `all` is never a plain collection', async () => {
  const feed = [
    ...FEED,
    { seq: 8, kind: 'collection', payload: { handle: 'all', title: 'Old all', channel: 'dose-web', members: [{ storefront_uid: LISTING, position: 0 }] } },
    { seq: 9, kind: 'collection', payload: { all_order: { channel: 'dose-web', members: [{ storefront_uid: SHIRT, position: 0 }] } } },
  ];
  const cat = await make(fakeConnector({ feed }).fetchFn).catalogue();
  assert.deepEqual(cat.products.map((p) => p.handle), ['oxford', 'lime-can'], 'the ordered product first, the rest after');
  assert.ok(cat.products.every((p) => p.collections.includes('all')));
  assert.deepEqual(cat.collections.map((c) => c.handle), ['all', 'cans']);
  assert.deepEqual(cat.collections[0], { handle: 'all', title: 'All products', description: '', productUids: [SHIRT, LISTING] });

  const other = await make(fakeConnector({ feed: [...FEED, { seq: 8, kind: 'collection', payload: { all_order: { channel: 'other-web', members: [{ storefront_uid: SHIRT, position: 0 }] } } }] }).fetchFn).catalogue();
  assert.ok(!other.collections.some((c) => c.handle === 'all'), "another channel's order is not ours");
});

test('without all_order (connector 0.3.0, or the record removed) the catalogue is as before', async () => {
  const before = await make(fakeConnector().fetchFn).catalogue();
  assert.deepEqual(before.collections.map((c) => c.handle), ['cans']);
  assert.ok(before.products.every((p) => !p.collections.includes('all')));

  const feed = [
    ...FEED,
    { seq: 8, kind: 'collection', payload: { all_order: { channel: 'dose-web', members: [{ storefront_uid: SHIRT, position: 0 }] } } },
    { seq: 9, kind: 'collection', payload: { all_order: { deleted: true, reason: 'unlisted', channel: 'dose-web' } } },
  ];
  const removed = await make(fakeConnector({ feed }).fetchFn).catalogue();
  assert.deepEqual(removed.collections.map((c) => c.handle), ['cans'], 'a removed order leaves no All collection behind');
});

test('a payment starts at the ERP, which answers payments.lk\'s page; the shopper is sent only to payments.lk', async () => {
  const req = {
    reference: 'abcdef0123456789abcd', amountMinor: 75000, currency: 'LKR', returnUrl: 'https://shop.example/checkout/return?order=1',
    customer: { firstName: 'A', lastName: 'B', email: 'a@example.com', phone: '+94770000000' },
    billing: { street: '1 Lane', city: 'Colombo', postcode: '', country: 'LKA' }, description: 'Order CO-1', expiresAt: '2026-11-03T10:24:00.000Z',
  };
  // payments.lk serves its pages on the bare host (sandbox test page, 16 Dec 2026).
  const page = { ok: true, gateway: 'payments_lk', kind: 'redirect', url: 'https://payments.lk/l/abc123' };
  const { calls, fetchFn } = fakeConnector({ answers: { payment_initiate: page } });
  assert.deepEqual(await make(fetchFn).initiatePayment(req), { kind: 'redirect', url: page.url });
  const sent = calls.find((c) => c.method === 'payment_initiate')!;
  assert.equal(sent.scope, 'platform-quote');
  assert.equal(sent.body.reference, 'abcdef0123456789abcd');
  assert.equal(sent.body.expires_at, '2026-11-03T10:24:00.000Z');

  const sub = fakeConnector({ answers: { payment_initiate: { ...page, url: 'https://checkout.payments.lk/c/chk_1' } } });
  assert.equal(((await make(sub.fetchFn).initiatePayment(req)) as { url: string }).url, 'https://checkout.payments.lk/c/chk_1');
  const elsewhere = fakeConnector({ answers: { payment_initiate: { ...page, url: 'https://payments.lk.evil.example/c/1' } } });
  await assert.rejects(make(elsewhere.fetchFn).initiatePayment(req), (e: unknown) => e instanceof PortsError && e.reason === 'erp_refused');
  const plain = fakeConnector({ answers: { payment_initiate: { ...page, url: 'http://payments.lk/l/abc123' } } });
  await assert.rejects(make(plain.fetchFn).initiatePayment(req), (e: unknown) => e instanceof PortsError && e.reason === 'erp_refused');
  for (const url of ['https://x@checkout.payments.lk/c/1', 'https://x:y@payments.lk/l/1', 'https://checkout.payments.lk:8443/c/1']) {
    const odd = fakeConnector({ answers: { payment_initiate: { ...page, url } } });
    await assert.rejects(make(odd.fetchFn).initiatePayment(req), (e: unknown) => e instanceof PortsError && e.reason === 'erp_refused', url);
  }
  const sdk = fakeConnector({ answers: { payment_initiate: { ok: true, gateway: 'payable', sdk_url: 'https://ipgsdk.payable.lk/x.js', payload: {} } } });
  await assert.rejects(make(sdk.fetchFn).initiatePayment(req), (e: unknown) => e instanceof PortsError && e.reason === 'erp_refused');
});
