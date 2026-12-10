import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { PgStore } from '../src/core/pg-store.ts';
import { PgFeedStore } from '../src/storefront/pg-feed-store.ts';
import { createCommerce, PortsError } from '../src/index.ts';
import { createMockBackend } from '../src/mock/backend.ts';
import { CONTACT, ctx, SECRET, signUp, tokenOf, signedUp } from './helpers.ts';

/*
 * The Postgres store against a real Postgres. Runs only when TEST_DATABASE_URL is set, e.g. the local Docker one:
 *   TEST_DATABASE_URL=postgres://cms:<DATABASE_PASSWORD>@127.0.0.1:55432/cms node --test test/pg-store.test.ts
 * Uses a throw-away schema and drops it afterwards.
 */
const url = process.env.TEST_DATABASE_URL;
const schema = `shop_test_${process.pid}`;
let store: PgStore;

before(() => {
  if (url) store = new PgStore({ connectionString: url, schema });
});
after(async () => {
  if (!url) return;
  const pg = (await import('pg')).default;
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  await c.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await c.end();
  await store.close();
});

// No database needed for these three: nothing listens on port 1.
const NOWHERE = 'postgres://x:y@127.0.0.1:1/x';

test('pools give up waiting for a connection after 10 seconds instead of hanging a page', async () => {
  const s = new PgStore({ connectionString: NOWHERE });
  const f = new PgFeedStore({ connectionString: NOWHERE, lockName: 't' });
  assert.equal((s as unknown as { pool: { options: { connectionTimeoutMillis: number } } }).pool.options.connectionTimeoutMillis, 10_000);
  assert.equal((f as unknown as { pool: { options: { connectionTimeoutMillis: number } } }).pool.options.connectionTimeoutMillis, 10_000);
  await Promise.all([s.close(), f.close()]);
});

test("runOutsideLock leaves the lock's connection behind (background work never runs on it)", async () => {
  const s = new PgStore({ connectionString: NOWHERE });
  const als = (s as unknown as { als: AsyncLocalStorage<unknown> }).als;
  assert.equal(als.run('locked-client', () => s.runOutsideLock(() => als.getStore())), undefined);
  assert.equal(als.run('locked-client', () => als.getStore()), 'locked-client');
  await s.close();
});

test('the feed store tries its migration again after a failure, as PgStore does', async () => {
  const f = new PgFeedStore({ connectionString: NOWHERE, lockName: 't' });
  const first = f.migrate();
  await assert.rejects(first);
  assert.notEqual(f.migrate(), first, 'a fresh try, not the cached failure');
  await assert.rejects(f.migrate());
  await f.close();
});

function ports(s: PgStore, signIn: 'email-code' | 'password' = 'email-code') {
  const mock = createMockBackend({ gatewaySecret: `${SECRET}:gw` });
  return {
    mock,
    ports: createCommerce({
      adapter: 'mock', backend: mock.backend, store: s, mailer: { send: async () => {} }, currency: 'LKR', country: 'LKA', orderPrefix: 'TST',
      shopName: 'Test Shop', siteOrigin: 'http://127.0.0.1:4321', signIn, fulfilmentKinds: ['delivery', 'pickup'], secret: SECRET, catalogueTtlMs: 0,
      exposeDevCodes: true, mobileSignIn: true,
    }),
  };
}

test('checkout state survives in Postgres and orders confirm once', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const { ports: p, mock } = ports(store);
  await p.addToCart(ctx(1), { handle: 'everyday-tote', qty: 2 });
  await p.setContact(ctx(1), CONTACT);
  await p.setFulfilment(ctx(1), { optionId: 'delivery-colombo' });
  const q = await p.quoteCheckout(ctx(1));
  const s = await p.startPayment(ctx(1), { quoteId: q.quoteId, returnUrl: 'http://127.0.0.1:4321/checkout/return' });
  assert.match(s.order.number, /^TST-1\d{4}$/);
  mock.gateway.receive(mock.gateway.makeNotice((s.payment as { payload: Record<string, string> }).payload.invoiceId, 'paid')!);
  // A second commerce instance on the same database (another server) sees the same order.
  const other = ports(store).ports;
  assert.equal((await other.getOrderStatus(s.order.orderId, { accessToken: s.accessToken })).status, 'awaiting_payment'); // its mock gateway has not seen the payment...
  assert.equal((await p.getOrderStatus(s.order.orderId, { accessToken: s.accessToken })).status, 'confirmed');
  assert.equal((await other.getOrderStatus(s.order.orderId, { accessToken: s.accessToken })).status, 'confirmed'); // ...but reads the confirmed order
  assert.equal(mock.placed.size, 1);
});

test('the background check finds unfinished orders in Postgres and settles them', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const { ports: p, mock } = ports(store);
  await p.addToCart(ctx(81), { handle: 'notebook', qty: 1 });
  await p.setContact(ctx(81), CONTACT);
  await p.setFulfilment(ctx(81), { optionId: 'pickup-main' });
  const s = await p.startPayment(ctx(81), { quoteId: (await p.quoteCheckout(ctx(81))).quoteId, returnUrl: 'http://127.0.0.1:4321/checkout/return' });
  assert.ok((await store.ordersToSettle(new Date(0), 500)).some((o) => o.orderId === s.order.orderId));
  mock.gateway.receive(mock.gateway.makeNotice((s.payment as { payload: Record<string, string> }).payload.invoiceId, 'paid')!);
  await p.settlePending();
  assert.equal((await store.getOrder(s.order.orderId))!.status, 'confirmed');
  assert.ok(!(await store.ordersToSettle(new Date(0), 500)).some((o) => o.orderId === s.order.orderId));
});

test('password accounts: one account per email and mobile, sign-in by mobile (switch on), single-use reset and confirmation links', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const { ports: p } = ports(store, 'password');
  const c = await signedUp(p, ctx(21), signUp({ email: 'asha@example.com', mobile: '077 123 4567', password: 'correct horse' }));
  assert.equal(c.phone, '+94771234567');
  // A taken mobile gets the same answer as a new one; the new account is made without it (one account per mobile).
  assert.equal((await p.register(ctx(22), signUp({ email: 'x@example.com', mobile: '0771234567', password: 'correct horse' }))).status, 'check_email');
  assert.equal((await store.getCustomerByEmail('x@example.com'))!.phone, null);
  const other = ports(store, 'password').ports; // another server, same database
  assert.equal((await other.signIn(ctx(23), { method: 'password', login: '0771234567', password: 'correct horse' })).status, 'signed_in');
  const link = (await other.requestPasswordReset(ctx(23), { login: 'asha@example.com' })).devLink!;
  const token = new URL(link).searchParams.get('token')!;
  await p.resetPassword(ctx(24), { token, password: 'a new password' });
  await assert.rejects(other.resetPassword(ctx(25), { token, password: 'again again' }), (e) => e instanceof PortsError && e.reason === 'token_invalid');
  // Email confirmation links live in Postgres too (email_verifications): single use, on any server.
  const verify = tokenOf(c.devLink!);
  assert.equal((await other.verifyEmail(ctx(26), { token: verify, password: 'a new password' })).emailVerified, true);
  await assert.rejects(p.verifyEmail(ctx(26), { token: verify }), (e) => e instanceof PortsError && e.reason === 'token_invalid');
});

test('two baskets racing for the last items: only one gets them', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const { ports: p } = ports(store);
  for (const n of [11, 12]) {
    await p.addToCart(ctx(n), { handle: 'linen-napkins', qty: 2 }); // only 3 sellable
    await p.setContact(ctx(n), CONTACT);
    await p.setFulfilment(ctx(n), { optionId: 'pickup-main' });
  }
  const results = await Promise.allSettled([p.quoteCheckout(ctx(11)), p.quoteCheckout(ctx(12))]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
  assert.equal((lost.reason as PortsError).reason, 'out_of_stock');
});

test('many checkouts at once never freeze the connection pool', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const small = new PgStore({ connectionString: url!, schema, max: 2 });
  try {
    const { ports: p } = ports(small);
    const sessions = [61, 62, 63, 64, 65, 66]; // fresh sessions: earlier tests sign some low numbers in as accounts
    for (const n of sessions) {
      await p.addToCart(ctx(n), { handle: 'notebook', qty: 1 });
      await p.setContact(ctx(n), CONTACT);
      await p.setFulfilment(ctx(n), { optionId: 'pickup-main' });
    }
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('checkouts froze')), 20000));
    const all = Promise.allSettled(sessions.map((n) => p.quoteCheckout(ctx(n))));
    const results = (await Promise.race([all, timeout])) as PromiseSettledResult<unknown>[];
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, sessions.length);
  } finally {
    await small.close();
  }
});

test('saved addresses and the customer sync outbox live in Postgres', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const { ports: p, mock } = ports(store, 'password');
  const me = await signedUp(p, ctx(31), signUp({ firstName: 'Pg', lastName: 'Addr', email: 'pg-addr@example.com', mobile: '0775550001', password: 'pg password 1' }));
  mock.faults.customer = true;
  const home = await p.saveAddress(ctx(31), { name: 'Pg Addr', line1: '1 Road', city: 'Colombo', district: 'Colombo', phone: '0775550001', label: 'Home' });
  await p.saveAddress(ctx(31), { name: 'Pg Addr', line1: '2 Road', city: 'Kandy', district: 'Kandy', phone: '0775550001' });
  assert.deepEqual((await p.listAddresses(ctx(31))).map((a) => [a.id === home.id, a.defaultShipping, a.defaultBilling]), [[true, true, true], [false, false, false]]);
  const queued = await store.getCustomerSync(me.id);
  assert.ok(queued && queued.sentRevision < queued.revision && queued.dueAt);
  mock.faults.customer = false;
  await store.saveCustomerSync({ ...queued!, dueAt: new Date(Date.now() - 1000).toISOString() });
  assert.equal((await p.flushCustomerSync()).delivered >= 1, true);
  assert.equal(mock.customerUpserts.at(-1)!.addresses.length, 2);
  assert.match((await store.getCustomer(me.id))?.erpRef ?? '', /^CUST-MOCK-/);
});

test('a password reset signs the other Postgres sessions out and keeps this one', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const { ports: p } = ports(store, 'password');
  await signedUp(p, ctx(41), { firstName: 'Nimal', lastName: 'Silva', email: 'nimal@example.com', mobile: '077 765 4321', password: 'correct horse', confirmPassword: 'correct horse', consent: { accepted: true, version: '2026-11-02' } });
  await p.signIn(ctx(42), { method: 'password', login: 'nimal@example.com', password: 'correct horse' });
  const link = (await p.requestPasswordReset(ctx(43), { login: 'nimal@example.com' })).devLink!;
  await p.resetPassword(ctx(43), { token: new URL(link).searchParams.get('token')!, password: 'a new password' });
  assert.ok(await p.getCustomer(ctx(43)));
  assert.equal(await p.getCustomer(ctx(41)), null);
  assert.equal(await p.getCustomer(ctx(42)), null);
});

test('sessions signed in before customer_id existed are filled in by the migration, so a reset reaches them', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const { ports: p } = ports(store, 'password');
  const c = await signedUp(p, ctx(51), { firstName: 'Kamal', lastName: 'Fernando', email: 'kamal@example.com', mobile: '077 555 1234', password: 'correct horse', confirmPassword: 'correct horse', consent: { accepted: true, version: '2026-11-02' } });
  // Make the row look like one saved by the previous release: customer in the data, no customer_id column value.
  const pg = (await import('pg')).default;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query(`UPDATE ${schema}.sessions SET customer_id = NULL WHERE id = $1`, [ctx(51).sessionId]);
  await client.end();
  const restarted = new PgStore({ connectionString: url!, schema }); // a new server runs the migration again
  try {
    assert.equal(await restarted.signOutOtherSessions(c.id, 'none'), 1);
    assert.equal((await restarted.getSession(ctx(51).sessionId))?.customerId, null);
  } finally {
    await restarted.close();
  }
});

test('account setup links (account_setups): a guest order makes the account, the link works once, the other links end', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  // The table on its own: only the token's HMAC is a key; ending a customer's links marks every unused one.
  const t = '2026-11-03T10:00:00.000Z';
  const rec = (tokenHash: string, customerId: string) => ({ tokenHash, customerId, email: `${customerId}@example.com`, createdAt: t, expiresAt: '2026-11-10T10:00:00.000Z', usedAt: null });
  await store.saveAccountSetup(rec('h-1', 'cust-a'));
  await store.saveAccountSetup(rec('h-2', 'cust-a'));
  await store.saveAccountSetup(rec('h-3', 'cust-b'));
  assert.equal((await store.getAccountSetup('h-1'))?.customerId, 'cust-a');
  assert.equal(await store.endAccountSetups('cust-a', t), 2);
  assert.equal((await store.getAccountSetup('h-2'))?.usedAt, t);
  assert.equal((await store.getAccountSetup('h-3'))?.usedAt, null);
  assert.equal(await store.endAccountSetups('cust-a', t), 0);

  // End to end on Postgres: a guest order on one server, the setup link opened on another.
  const { ports: p, mock } = ports(store, 'password');
  const contact = { ...CONTACT, email: 'guest.pg@example.com', phone: '+94770001111' };
  await p.addToCart(ctx(61), { handle: 'notebook', qty: 1 });
  await p.setContact(ctx(61), contact);
  await p.setFulfilment(ctx(61), { optionId: 'delivery-colombo' });
  const q = await p.quoteCheckout(ctx(61));
  const s = await p.startPayment(ctx(61), { quoteId: q.quoteId, returnUrl: 'http://127.0.0.1:4321/checkout/return' });
  mock.gateway.receive(mock.gateway.makeNotice((s.payment as { payload: Record<string, string> }).payload.invoiceId, 'paid')!);
  const order = await p.getOrderStatus(s.order.orderId, { accessToken: s.accessToken });
  assert.equal(order.accountSetupPending, true);
  const c = (await store.getCustomerByEmail('guest.pg@example.com'))!;
  assert.equal(c.createdFrom, 'guest-order');
  const link = (await p.requestPasswordReset(ctx(62), { login: 'guest.pg@example.com' })).devLink!;
  assert.match(link, /\/account\/setup\?token=/);
  const other = ports(store, 'password').ports;
  const form = { token: tokenOf(link), password: 'correct horse', confirmPassword: 'correct horse', consent: { accepted: true as const, version: '2026-11-02' } };
  assert.equal((await other.setupAccount(ctx(63), form)).emailVerified, true);
  await assert.rejects(p.setupAccount(ctx(64), form), (e) => e instanceof PortsError && e.reason === 'token_invalid');
  assert.deepEqual((await other.getMyOrders(ctx(63))).map((o) => o.orderId), [s.order.orderId]);
});
