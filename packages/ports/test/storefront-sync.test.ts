import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryFeedStore, type FeedStore } from '../src/storefront/feed-store.ts';
import { PgFeedStore } from '../src/storefront/pg-feed-store.ts';
import { createFeedSync } from '../src/storefront/sync.ts';
import { blob, FEED, fakeConnector, make } from './storefront-fake.ts';

/*
 * The feed sync job (sync.ts) with the storefront adapter and a fake connector (storefront-fake.ts).
 * The Postgres cases run only when TEST_DATABASE_URL is set (as pg-store.test.ts), in a throw-away schema.
 */

const syncFor = (store: FeedStore, o: Parameters<typeof fakeConnector>[0] = {}, timeoutMs = 5_000) => {
  const fake = fakeConnector(o);
  const backend = make(fake.fetchFn, blob(), { feedStore: store });
  const sync = createFeedSync({ store, pull: (signal) => backend.pull(signal), intervalMs: 1_000, timeoutMs });
  return { fake, backend, sync };
};

async function crashThenCarryOn(store: FeedStore) {
  // Pages of 3; the ERP dies when asked for the rows after seq 3 (the second page).
  const { fake, sync } = syncFor(store, { pageSize: 3, failFeedOnceAfter: 3 });
  const first = await sync.runOnce();
  assert.ok(first !== 'skipped' && first.status === 'failed', JSON.stringify(first));
  assert.equal(await store.cursor(), 3, 'the first whole page and its cursor were kept');
  assert.equal(first.lastOkAt, null);

  const second = await sync.runOnce();
  assert.ok(second !== 'skipped' && second.status === 'ok', JSON.stringify(second));
  assert.equal(await store.cursor(), FEED[FEED.length - 1].seq);
  const asked = fake.calls.filter((c) => c.method === 'feed_changes').map((c) => c.body.since_seq);
  assert.deepEqual(asked, [0, 3, 3, 6], 'the second run carried on from seq 3, not from 0');
  assert.ok(second.lastOkAt);
  assert.deepEqual(await store.lastRun(), second, 'the dashboard reads the last run from the store');
}

test('after a crash half way, the next run carries on from the saved cursor (memory)', async () => {
  await crashThenCarryOn(new MemoryFeedStore());
});

test('pages read the shop copy and never wait on a slow ERP; the slow run is cut off and recorded', async () => {
  const store = new MemoryFeedStore();
  assert.equal((await syncFor(store).sync.runOnce() as { status: string }).status, 'ok');

  const slow = syncFor(store, { delayMs: 400 }, 150);
  const running = slow.sync.runOnce();
  const t0 = Date.now();
  const cat = await slow.backend.catalogue();
  const opts = await slow.backend.deliveryOptions();
  assert.ok(Date.now() - t0 < 100, `pages waited ${Date.now() - t0} ms`);
  assert.equal(cat.products.length, 2);
  assert.equal(opts.length, 2);
  const run = await running;
  assert.ok(run !== 'skipped' && run.status === 'timed_out', JSON.stringify(run));
  assert.match(run.error ?? '', /longer than 150 ms/);
  assert.ok(run.lastOkAt, 'the last good run is still known');
});

test('one copy at a time: a run while another is running is skipped', async () => {
  const store = new MemoryFeedStore();
  const a = syncFor(store, { delayMs: 100 });
  const b = syncFor(store);
  const [x, y] = await Promise.all([a.sync.runOnce(), b.sync.runOnce()]);
  assert.deepEqual([x === 'skipped', y === 'skipped'].sort(), [false, true]);
});

test('after a failure the timer waits longer (backoff), and stop() ends it', async () => {
  const store = new MemoryFeedStore();
  const fake = fakeConnector({ tamper: 'unsigned' }); // every answer refused
  const backend = make(fake.fetchFn, blob(), { feedStore: store });
  const sync = createFeedSync({ store, pull: (s) => backend.pull(s), intervalMs: 1_000, timeoutMs: 1_000 });
  sync.start();
  for (let i = 0; i < 100 && (await store.lastRun()) === null; i++) await new Promise((r) => setTimeout(r, 10));
  await new Promise((r) => setTimeout(r, 10));
  const st = await sync.status();
  sync.stop();
  assert.equal(st.last?.status, 'failed');
  assert.ok(st.nextInMs !== null && st.nextInMs > 1_000, `next run in ${st.nextInMs} ms, want more than the 1 s interval`);
  assert.equal((await sync.status()).nextInMs, null, 'stopped');
});

const url = process.env.TEST_DATABASE_URL;
const pgOpts = { skip: url ? false : 'set TEST_DATABASE_URL to run the Postgres cases' };
const schema = `feed_test_${process.pid}`;
const opened: PgFeedStore[] = [];
const pgStore = () => {
  const s = new PgFeedStore({ connectionString: url!, schema, lockName: 'dose.localhost' });
  opened.push(s);
  return s;
};
after(async () => {
  if (!url) return;
  const pg = (await import('pg')).default;
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  await c.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await c.end();
  await Promise.all(opened.map((s) => s.close()));
});

test('Postgres: two copies of the shop do not both sync (advisory lock)', pgOpts, async () => {
  const one = syncFor(pgStore(), { delayMs: 150 });
  const two = syncFor(pgStore(), { delayMs: 150 });
  const [x, y] = await Promise.all([one.sync.runOnce(), two.sync.runOnce()]);
  assert.deepEqual([x === 'skipped', y === 'skipped'].sort(), [false, true], JSON.stringify([x, y]));
  const ran = (x === 'skipped' ? two : one).fake.calls.filter((c) => c.method === 'feed_changes').length;
  const skipped = (x === 'skipped' ? one : two).fake.calls.length;
  assert.ok(ran > 0);
  assert.equal(skipped, 0, 'the skipped copy never called the ERP');
  // The lock is released after the run: the next run on the other copy goes ahead.
  assert.notEqual(await (x === 'skipped' ? one : two).sync.runOnce(), 'skipped');
});

test('Postgres: after a crash half way, the next run carries on from the saved cursor', pgOpts, async () => {
  const s = new PgFeedStore({ connectionString: url!, schema: `${schema}_b`, lockName: 'dose.localhost' });
  opened.push(s);
  try {
    await crashThenCarryOn(s);
    // A new copy of the shop (a restart) reads the same rows and cursor.
    const fresh = new PgFeedStore({ connectionString: url!, schema: `${schema}_b`, lockName: 'dose.localhost' });
    opened.push(fresh);
    const cat = await make(fakeConnector().fetchFn, blob(), { feedStore: fresh }).catalogue();
    assert.equal(cat.products.length, 2);
  } finally {
    const pg = (await import('pg')).default;
    const c = new pg.Client({ connectionString: url! });
    await c.connect();
    await c.query(`DROP SCHEMA IF EXISTS ${schema}_b CASCADE`);
    await c.end();
  }
});

// ------------------------------------------------------------------ order tracking through the feed

const ORDER = '019a4d5e-0000-7000-8000-000000000001';
const TRACK_FEED = [
  ...FEED,
  { seq: 8, kind: 'document', ref_doctype: 'Sales Order', ref_name: 'SAL-ORD-1', payload: {} },
  { seq: 9, kind: 'document', ref_doctype: 'Delivery Note', ref_name: 'MAT-DN-1', payload: {} },
  { seq: 10, kind: 'document', ref_doctype: 'Delivery Note', ref_name: 'MAT-DN-1', payload: {} },
  { seq: 11, kind: 'document', ref_doctype: 'Sales Invoice', ref_name: 'DESK-SALE', payload: {} },
];
const SHIPPED = {
  storefront_uid: ORDER, found: true, state: 'shipped', shipped_at: '2026-11-04T08:00:00+00:00', delivered_at: null, cancelled_at: null,
  returned_at: null, refunded_at: null, tracking: [{ courier_name: 'Pronto', tracking_number: 'PX123456' }],
};

test('order progress arrives with the feed: the documents a page marked are read with order_lifecycle and kept', async () => {
  const store = new MemoryFeedStore();
  const { fake, backend, sync } = syncFor(store, { feed: TRACK_FEED, lifecycle: { 'SAL-ORD-1': SHIPPED, 'MAT-DN-1': SHIPPED } });
  assert.equal((await sync.runOnce() as { status: string }).status, 'ok');
  const asked = fake.calls.filter((c) => c.method === 'order_lifecycle').flatMap((c) => c.body.documents.map((d: { name: string }) => d.name));
  assert.deepEqual(asked, ['SAL-ORD-1', 'MAT-DN-1', 'DESK-SALE'], 'each document once; a Desk sale resolves to no order');
  assert.equal(fake.calls.find((c) => c.method === 'order_lifecycle')!.scope, 'platform-read');
  const got = await backend.orderProgress!([ORDER, 'not-ours']);
  assert.deepEqual(Object.keys(got), [ORDER]);
  assert.deepEqual(got[ORDER], {
    state: 'shipped', shippedAt: '2026-11-04T08:00:00+00:00', deliveredAt: null, cancelledAt: null, returnedAt: null, refundedAt: null,
    tracking: [{ courier: 'Pronto', number: 'PX123456' }], asOf: '2026-11-04T09:00:00Z',
  });
});

test('a pay-later order carries whether the money is in; a card order has no payment part', async () => {
  const store = new MemoryFeedStore();
  const cod = { ...SHIPPED, state: 'delivered', payment: { state: 'part_paid', paid_minor: 1000, due_minor: 4000, paid_at: null } };
  const { backend, sync } = syncFor(store, { feed: TRACK_FEED, lifecycle: { 'SAL-ORD-1': cod } });
  await sync.runOnce();
  const p = (await backend.orderProgress!([ORDER]))[ORDER];
  assert.equal(p.state, 'delivered');
  assert.deepEqual(p.payment, { state: 'part_paid', paidMinor: 1000, dueMinor: 4000, paidAt: null });
});

test('if order_lifecycle fails, the feed page is still saved without that progress: one bad document never holds up the catalogue', async () => {
  const store = new MemoryFeedStore();
  const first = syncFor(store, { feed: TRACK_FEED, failLifecycle: true });
  const run = await first.sync.runOnce();
  assert.ok(run !== 'skipped' && run.status === 'ok', JSON.stringify(run));
  assert.equal(await store.cursor(), TRACK_FEED[TRACK_FEED.length - 1].seq, 'the cursor moved on');
  assert.ok((await store.snapshot()).sweeps, 'the sweeps ran');
  assert.equal((await first.backend.orderProgress!([ORDER]))[ORDER], undefined, 'that progress comes with the order\'s next change');
});

test('if the feed itself fails, the stock, price and size sweeps still run; the run is recorded as failed', async () => {
  const store = new MemoryFeedStore();
  const { sync } = syncFor(store, { pageSize: 3, failFeedOnceAfter: 3 });
  const run = await sync.runOnce();
  assert.ok(run !== 'skipped' && run.status === 'failed');
  assert.ok((await store.snapshot()).sweeps, 'the sweeps ran');
});
