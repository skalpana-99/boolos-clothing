import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createStorefrontBackend } from '../src/storefront/backend.ts';
import { uuidv7 } from '../src/core/uuid7.ts';

/*
 * The storefront_connector adapter against a REAL local ERPNext with the connector installed (a test bench on this PC,
 * test data only). Skipped unless STOREFRONT_LIVE_KEYS and STOREFRONT_LIVE_API name the local key and credential files:
 *   STOREFRONT_LIVE_URL   default http://127.0.0.1:8090
 *   STOREFRONT_LIVE_SITE  default dose.localhost        STOREFRONT_LIVE_CHANNEL default dose-web
 *   STOREFRONT_LIVE_KEYS  the shop's key blob (platform private keys + the connector public key), JSON file
 *   STOREFRONT_LIVE_API   {"api_key", "api_secret"} of the connector's integration user, JSON file
 * It places one real (test) order on that ERPNext.
 */

const env = process.env;
const live = !!(env.STOREFRONT_LIVE_KEYS && env.STOREFRONT_LIVE_API);
const opts = { skip: live ? false : 'set STOREFRONT_LIVE_KEYS and STOREFRONT_LIVE_API to run against a local ERPNext' };

function backend() {
  const api = JSON.parse(readFileSync(env.STOREFRONT_LIVE_API!, 'utf8'));
  const site = env.STOREFRONT_LIVE_SITE ?? 'dose.localhost';
  return createStorefrontBackend({
    baseUrl: env.STOREFRONT_LIVE_URL ?? 'http://127.0.0.1:8090',
    site,
    merchant: site.split('.')[0].replace(/-/g, ''),
    channel: env.STOREFRONT_LIVE_CHANNEL ?? 'dose-web',
    apiKey: api.api_key,
    apiSecret: api.api_secret,
    keys: readFileSync(env.STOREFRONT_LIVE_KEYS!, 'utf8'),
    allowedPaymentOrigins: ['https://ipgsandbox.payable.lk'],
    timeoutMs: 60_000,
  });
}

test('live: catalogue, delivery, quote, order, replay, order tracking and customer sync on a local ERPNext', opts, async () => {
  const b = backend();
  const cat = await b.catalogue();
  assert.ok(cat.products.length > 0, 'the feed gave products');
  const buyable = cat.products.find((p) => p.purchasable && p.availability !== 'out' && !p.variants?.length);
  assert.ok(buyable, `a purchasable product in stock: ${cat.products.map((p) => `${p.handle}:${p.purchasable}:${p.availability}`).join(' ')}`);

  const options = await b.deliveryOptions();
  const delivery = options.find((o) => o.kind === 'delivery');
  assert.ok(delivery, `a delivery zone: ${JSON.stringify(options)}`);

  const lines = [{ uid: buyable!.uid, qty: 1 }];
  const q = await b.quoteCart({ cartId: 'live-cart', lines, fulfilment: delivery!, currency: 'LKR' });
  assert.equal(q.deliveryMinor, delivery!.feeMinor, 'the zone fee');
  assert.equal(q.totalMinor, q.subtotalMinor - q.discountMinor + q.deliveryMinor);
  assert.equal(q.currency, 'LKR');

  const orderId = uuidv7();
  const order = {
    orderId, number: `LIVE-${orderId.slice(-6)}`, cartId: 'live-cart', lines,
    quote: { quoteId: 'live-quote', totalMinor: q.totalMinor, currency: q.currency },
    payment: { reference: orderId.replace(/-/g, '').slice(0, 20), transactionId: `sim-${orderId.slice(-8)}`, amountMinor: q.totalMinor, paidOn: new Date().toISOString().slice(0, 10) },
    shopper: { email: `live+${orderId.slice(-6)}@example.com`, phone: '+94770000001', firstName: 'Live', lastName: 'Test' },
    fulfilment: { optionId: delivery!.id, kind: 'delivery' as const },
    shipTo: { line1: '1 Test Lane', line2: '', city: 'Test City', postcode: '', area: delivery!.areas[0] },
    billTo: { line1: '2 Billing Road', line2: '', city: 'Test City', postcode: '00100', area: '' },
    note: 'Live adapter test - leave at the gate',
  };
  const placed = await b.placeOrder(order);
  assert.match(placed.erpRef, /^SAL-ORD-/);
  assert.equal(placed.replay, false);
  const again = await b.placeOrder(order);
  assert.deepEqual(again, { erpRef: placed.erpRef, replay: true }, 'the same order id is one order');

  // Order tracking: the next pull reads the new order's documents from the feed and keeps its progress.
  await b.pull();
  const progress = (await b.orderProgress!([orderId]))[orderId];
  assert.equal(progress?.state, 'placed', JSON.stringify(progress));
  assert.deepEqual(progress.tracking, []);

  const c = await b.upsertCustomer!({ customerId: '3b6167b5-6e6f-4980-b724-53127540085e', revision: 1, editedAt: new Date().toISOString(), name: 'Live Test Shopper', email: 'live.shopper@example.com', phone: '+94770000002', emailVerified: false, addresses: [] });
  assert.ok(c.erpRef, 'customer_apply answered');
});
