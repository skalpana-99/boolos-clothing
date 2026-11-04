import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createCommerce, createConnectorBackend, MemoryStore } from '../src/index.ts';
import { loadSigningKeys, METHOD_SCOPES, signEnvelope } from '../src/connector/envelope.ts';
import { CONTACT, ctx } from './helpers.ts';

/*
 * End to end against the LOCAL TEST ERPNext (infra/erpnext): the real connector app inside real ERPNext, with the
 * provisional data model and the stand-in payment. Skipped unless it is running:
 *   node scripts/erp-local.mjs up   then   ERPNEXT_TEST=1 pnpm --filter @surge/ports test
 * Uses the template's .env (signing keys, the local API key). Writes test orders into that ERPNext only.
 */
const root = resolve(import.meta.dirname, '..', '..', '..');
const envFile = resolve(root, '.env');
const env: Record<string, string> = existsSync(envFile)
  ? Object.fromEntries(readFileSync(envFile, 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]))
  : {};
const skip = process.env.ERPNEXT_TEST !== '1' && 'set ERPNEXT_TEST=1 with the local ERPNext running (scripts/erp-local.mjs up)';
const base = 'http://127.0.0.1:8090';
const SITE = 'erp.localhost';
const auth = () => `token ${env.ERP_LOCAL_API_KEY}:${env.ERP_LOCAL_API_SECRET}`;

/** One raw call to the connector endpoint. `envelope` may be given to send an exact (e.g. replayed) envelope. */
async function call(method: string, body: unknown, opts: { envelope?: string; authorization?: string | null } = {}) {
  const keys = loadSigningKeys(env.ERP_SIGNING_KEYS, 'test-shop');
  const envelope = opts.envelope ?? signEnvelope(keys[METHOD_SCOPES[method]], { site: SITE, merchant: 'test-shop', method, body });
  const res = await fetch(`${base}/api/method/surge_site_connector.api.call`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(opts.authorization === null ? {} : { authorization: opts.authorization ?? auth() }) },
    body: JSON.stringify({ envelope }),
  });
  const json = (await res.json().catch(() => ({}))) as { message?: Record<string, unknown> };
  return { status: res.status, answer: (json.message ?? json) as { ok: boolean; reason?: string; body?: any }, envelope };
}

/** Pay a stand-in payment the way a shopper's browser would. */
async function payStandIn(url: string) {
  const ref = new URL(url).searchParams.get('ref')!;
  const res = await fetch(url.split('?')[0], { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `ref=${ref}&outcome=paid` });
  assert.equal(res.status, 303);
  return ref;
}

const SHOPPER = { email: 'erp-test@example.com', phone: '+94771234567', first_name: 'Erp', last_name: 'Test' };
const BILLING = { street: '1 Galle Road', city: 'Colombo', postcode: '00300', country: 'LKA' };
const LINES = [{ uid: '0193a000-0000-7000-8000-000000000004', qty: 1 }]; // notebook, Rs 950

test('a shop checkout through the ports reaches a paid order in ERPNext', { skip }, async () => {
  const p = createCommerce({
    adapter: 'connector',
    backend: createConnectorBackend({ baseUrl: base, site: SITE, merchant: 'test-shop', channel: 'test-shop-web', apiKey: env.ERP_LOCAL_API_KEY, apiSecret: env.ERP_LOCAL_API_SECRET, signingKeys: env.ERP_SIGNING_KEYS, allowedPaymentOrigins: [base] }),
    store: new MemoryStore(),
    mailer: { send: async () => {} },
    currency: 'LKR', country: 'LKA', orderPrefix: 'TST', shopName: 'Test Shop', siteOrigin: 'http://127.0.0.1:4321',
    signIn: 'none', fulfilmentKinds: ['delivery', 'pickup'], secret: 'test-secret-that-is-long-enough-123456', catalogueTtlMs: 0,
  });
  const c = ctx(4242);
  await p.addToCart(c, { handle: 'ceramic-mug', qty: 1 });
  await p.setContact(c, CONTACT);
  await p.setFulfilment(c, { optionId: 'pickup-main' });
  const q = await p.quoteCheckout(c);
  assert.equal(q.totalMinor, 180000, 'ERPNext prices the mug at Rs 1,800');
  const s = await p.startPayment(c, { quoteId: q.quoteId, returnUrl: 'http://127.0.0.1:4321/checkout/return' });
  assert.equal(s.payment.kind, 'redirect');
  await payStandIn((s.payment as { url: string }).url);
  assert.equal((await p.getOrderStatus(s.order.orderId, { accessToken: s.accessToken })).status, 'confirmed');
});

test('place_order is safe to repeat; a changed order or a reused payment is refused', { skip }, async () => {
  const reference = randomBytes(10).toString('hex');
  const quote = await call('quote_cart', { lines: LINES, currency: 'LKR', fulfilment_id: 'pickup-main' });
  assert.equal(quote.answer.ok, true);
  const total = quote.answer.body.total_minor;
  const init = await call('payment_initiate', { reference, amount_minor: total, currency: 'LKR', customer: SHOPPER, billing: BILLING, return_url: 'http://127.0.0.1:4321/checkout/return', description: 'test' });
  assert.equal(init.answer.ok, true);
  const order = {
    order_id: randomUUID(), number: 'TST-90001', lines: LINES, quote: { total_minor: total, currency: 'LKR' },
    payment: { reference }, fulfilment: { option_id: 'pickup-main' }, shopper: SHOPPER, ship_to: null, note: '',
  };
  const early = await call('place_order', order);
  assert.equal(early.answer.reason, 'payment_not_confirmed', 'no order before the payment is verified');

  await payStandIn(init.answer.body.url);
  // Two copies at the same moment (a double click, a retry racing the first try): exactly one Sales Order.
  const both = await Promise.all([call('place_order', order), call('place_order', order)]);
  assert.ok(both.every((r) => r.answer.ok), JSON.stringify(both.map((r) => r.answer)));
  assert.deepEqual(both.map((r) => r.answer.body.replay).sort(), [false, true]);
  assert.equal(both[0].answer.body.erp_ref, both[1].answer.body.erp_ref);
  const first = both.find((r) => !r.answer.body.replay)!;
  const again = await call('place_order', order);
  assert.deepEqual(again.answer.body, { erp_ref: first.answer.body.erp_ref, replay: true }, 'a repeat returns the same Sales Order');
  const changed = await call('place_order', { ...order, note: 'different' });
  assert.equal(changed.answer.reason, 'conflict');
  const reused = await call('place_order', { ...order, order_id: randomUUID() });
  assert.equal(reused.answer.reason, 'conflict', 'one payment backs only one order');
});

test('the endpoint refuses callers without the connector API user, replays and unsigned requests', { skip }, async () => {
  const guest = await call('health', {}, { authorization: null });
  assert.equal(guest.status, 403);
  const ok = await call('health', {});
  assert.equal(ok.answer.ok, true);
  assert.equal(ok.answer.body.erp.kind, 'erpnext');
  const replay = await call('health', {}, { envelope: ok.envelope });
  assert.equal(replay.answer.ok, false, 'the same envelope never works twice');
  const unsigned = await call('health', {}, { envelope: 'not.a.envelope' });
  assert.equal(unsigned.answer.ok, false);
});
