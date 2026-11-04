import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createConnectorBackend, createCommerce, generateKeySet, MemoryStore, PortsError } from '../src/index.ts';
import { CONTACT, ctx } from './helpers.ts';

/*
 * End to end: the REAL connector adapter (signed requests) against the connector's REAL request checks and shop
 * functions, served by the local harness with a stand-in ERP (connector/harness/serve.py). Needs Python 3.
 */
const root = resolve(import.meta.dirname, '..', '..', '..');
const python = process.platform === 'win32' ? 'python' : 'python3';
const hasPython = spawnSync(python, ['--version']).status === 0;
const harnessScript = join(root, 'connector', 'harness', 'serve.py');
const hasHarness = hasPython && existsSync(harnessScript);
const port = 4390 + Math.floor(Math.random() * 50);
const base = `http://127.0.0.1:${port}`;
let harness: ChildProcess | null = null;
let dir = '';
const keys = generateKeySet('test-shop');

before(async () => {
  if (!hasHarness) return;
  dir = mkdtempSync(join(tmpdir(), 'connector-test-'));
  writeFileSync(join(dir, 'keys.json'), JSON.stringify(keys.publicKeys));
  harness = spawn(python, ['-I', harnessScript, '--port', String(port), '--keys', join(dir, 'keys.json'), '--site', 'local-erp', '--merchant', 'test-shop'], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(`${base}/_harness/sdk.js`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error('harness did not start');
});
after(() => {
  harness?.kill();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

function ports(signingKeys = keys.privateKeys, allowedPaymentOrigins = [base]) {
  return createCommerce({
    adapter: 'connector',
    backend: createConnectorBackend({ baseUrl: base, site: 'local-erp', merchant: 'test-shop', channel: 'test-shop-web', apiKey: 'k', apiSecret: 's', signingKeys: JSON.stringify(signingKeys), allowedPaymentOrigins }),
    store: new MemoryStore(),
    mailer: { send: async () => {} },
    currency: 'LKR', country: 'LKA', orderPrefix: 'TST', shopName: 'Test Shop', siteOrigin: 'http://127.0.0.1:4321',
    signIn: 'none', fulfilmentKinds: ['delivery', 'pickup'], secret: 'test-secret-that-is-long-enough-123456', catalogueTtlMs: 0,
  });
}

test('full checkout through the real connector adapter and the connector checks', { skip: !hasHarness && 'Connector harness not found' }, async () => {
  const p = ports();
  const products = await p.getProducts();
  assert.ok(products.find((x) => x.handle === 'everyday-tote'));
  await p.addToCart(ctx(), { handle: 'everyday-tote', qty: 2 });
  await p.setContact(ctx(), CONTACT);
  await p.setFulfilment(ctx(), { optionId: 'delivery-colombo' });
  const q = await p.quoteCheckout(ctx());
  assert.equal(q.totalMinor, 935000);
  const s = await p.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: 'http://127.0.0.1:4321/checkout/return' });
  assert.equal(s.payment.kind, 'sdk');
  assert.equal((await p.getOrderStatus(s.order.orderId, { accessToken: s.accessToken })).status, 'awaiting_payment');
  const ref = (s.payment as { payload: Record<string, string> }).payload.invoiceId;
  const n = await fetch(`${base}/_harness/notice`, { method: 'POST', body: JSON.stringify({ reference: ref, outcome: 'paid' }) });
  assert.equal(n.status, 200);
  assert.equal((await p.getOrderStatus(s.order.orderId, { accessToken: s.accessToken })).status, 'confirmed');
});

test('the ERP refuses requests signed with keys it does not know', { skip: !hasHarness && 'Connector harness not found' }, async () => {
  const stranger = generateKeySet('test-shop').privateKeys;
  const p = ports(stranger);
  await assert.rejects(p.getProducts(), (e: unknown) => e instanceof PortsError && e.reason === 'erp_refused');
});

test('signing keys may be given as base64 JSON', { skip: !hasHarness && 'Connector harness not found' }, async () => {
  const p = createCommerce({
    adapter: 'connector',
    backend: createConnectorBackend({ baseUrl: base, site: 'local-erp', merchant: 'test-shop', channel: 'c', apiKey: 'k', apiSecret: 's', signingKeys: Buffer.from(JSON.stringify(keys.privateKeys)).toString('base64'), allowedPaymentOrigins: [base] }),
    store: new MemoryStore(), mailer: { send: async () => {} }, currency: 'LKR', country: 'LKA', orderPrefix: 'TST', shopName: 'T',
    siteOrigin: 'http://127.0.0.1:4321', signIn: 'none', fulfilmentKinds: ['pickup'], secret: 'test-secret-that-is-long-enough-123456',
  });
  assert.ok((await p.getProducts()).length > 0);
});

test('a payment script from an origin that is not allowed is refused', { skip: !hasHarness && 'Connector harness not found' }, async () => {
  const p = ports(keys.privateKeys, ['https://ipgsdk.payable.lk']);
  await p.addToCart(ctx(7), { handle: 'notebook', qty: 1 });
  await p.setContact(ctx(7), CONTACT);
  await p.setFulfilment(ctx(7), { optionId: 'pickup-main' });
  const q = await p.quoteCheckout(ctx(7));
  await assert.rejects(p.startPayment(ctx(7), { quoteId: q.quoteId, returnUrl: 'http://127.0.0.1:4321/checkout/return' }), (e: unknown) => e instanceof PortsError && e.reason === 'erp_refused');
  assert.equal((await p.getCart(ctx(7))).editable, true, 'the basket is given back when the payment cannot start');
});

test('the ERP must be reached over https unless it is local', () => {
  assert.throws(
    () => createConnectorBackend({ baseUrl: 'http://erp.example.com', site: 's', merchant: 'test-shop', channel: 'c', apiKey: 'k', apiSecret: 's', signingKeys: JSON.stringify(keys.privateKeys), allowedPaymentOrigins: [] }),
    /https/,
  );
});

test('signing keys must belong to this merchant', () => {
  assert.throws(() => ports(generateKeySet('other-shop').privateKeys), /must be test-shop\.read/);
});
