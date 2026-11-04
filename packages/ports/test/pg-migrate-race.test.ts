import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { PgStore } from '../src/core/pg-store.ts';
import { PgFeedStore } from '../src/storefront/pg-feed-store.ts';

/*
 * Two copies of a shop starting at the same moment both create their tables. Postgres's CREATE ... IF NOT EXISTS is
 * not safe when two sessions run it at once (one fails on a duplicate key in pg_namespace or pg_type), so the setup
 * takes a transaction advisory lock first. Runs only when TEST_DATABASE_URL is set, in throw-away schemas.
 */

const url = process.env.TEST_DATABASE_URL;
const opts = { skip: url ? false : 'set TEST_DATABASE_URL to run against a real Postgres' };
const made: string[] = [];
const closers: (() => Promise<void>)[] = [];

after(async () => {
  if (!url) return;
  await Promise.all(closers.map((c) => c()));
  const pg = (await import('pg')).default;
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  for (const s of made) await c.query(`DROP SCHEMA IF EXISTS ${s} CASCADE`);
  await c.end();
});

test('the shopper store: four copies set up the same new schema at once', opts, async () => {
  const schema = `race_shop_${process.pid}`;
  made.push(schema);
  const stores = Array.from({ length: 4 }, () => new PgStore({ connectionString: url!, schema }));
  for (const s of stores) closers.push(() => s.close());
  const results = await Promise.allSettled(stores.map((s) => s.migrate()));
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'fulfilled', 'fulfilled', 'fulfilled'], JSON.stringify(results.map((r) => (r.status === 'rejected' ? String(r.reason) : 'ok'))));
});

test('the feed store: four copies set up the same new schema at once', opts, async () => {
  const schema = `race_feed_${process.pid}`;
  made.push(schema);
  const stores = Array.from({ length: 4 }, () => new PgFeedStore({ connectionString: url!, schema, lockName: 'x' }));
  for (const s of stores) closers.push(() => s.close());
  const results = await Promise.allSettled(stores.map((s) => s.migrate()));
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'fulfilled', 'fulfilled', 'fulfilled'], JSON.stringify(results.map((r) => (r.status === 'rejected' ? String(r.reason) : 'ok'))));
});
