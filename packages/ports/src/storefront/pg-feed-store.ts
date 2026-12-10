import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';
import { migrateUnderLock } from '../core/pg-migrate.ts';
import { emptyItems, type FeedSnapshot, type FeedStore, type ItemKind, type Op, type SyncRun, type Sweeps } from './feed-store.ts';

/*
 * The feed store in the shop's Postgres (feed-store.ts says what is kept). Its own module, like core/pg-store.ts, so
 * code that never touches Postgres (the mock, the tests) does not load `pg`.
 */

const SCHEMA_NAME = /^[a-z_][a-z0-9_]{0,40}$/;

/**
 * In the shop's Postgres. `tryLock` is a session advisory lock (pg_try_advisory_lock) held on one connection for the
 * run, so only one copy of the shop syncs at a time; if that copy dies, Postgres ends its session and the lock goes
 * with it. Every write of a run happens on that connection.
 */
export class PgFeedStore implements FeedStore {
  private pool: pg.Pool;
  private s: string;
  private lockKey: string;
  private ready: Promise<void> | null = null;
  private als = new AsyncLocalStorage<pg.PoolClient>();

  constructor(opts: { connectionString: string; schema?: string; ssl?: boolean; max?: number; lockName: string }) {
    const schema = opts.schema ?? 'shop';
    if (!SCHEMA_NAME.test(schema)) throw new Error('PgFeedStore: schema must be a plain lower-case name');
    this.s = schema;
    this.lockKey = `surge-feed-sync:${schema}:${opts.lockName}`;
    this.pool = new pg.Pool({ connectionString: opts.connectionString, max: opts.max ?? 3, connectionTimeoutMillis: 10_000, ssl: opts.ssl ? { rejectUnauthorized: true } : undefined });
  }

  private q(sql: string, params: unknown[] = []) {
    return (this.als.getStore() ?? this.pool).query(sql, params);
  }

  migrate(): Promise<void> {
    this.ready ??= (async () => {
      const s = this.s;
      await migrateUnderLock(this.pool, s, `
        CREATE SCHEMA IF NOT EXISTS ${s};
        CREATE TABLE IF NOT EXISTS ${s}.erp_feed (id int PRIMARY KEY CHECK (id = 1), seq bigint NOT NULL DEFAULT 0, last_run jsonb, updated_at timestamptz NOT NULL DEFAULT now());
        INSERT INTO ${s}.erp_feed (id) VALUES (1) ON CONFLICT DO NOTHING;
        CREATE TABLE IF NOT EXISTS ${s}.erp_items (kind text NOT NULL, key text NOT NULL, payload jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (kind, key));
        CREATE TABLE IF NOT EXISTS ${s}.erp_sweeps (id int PRIMARY KEY CHECK (id = 1), payload jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
      `);
    })().catch((e) => {
      this.ready = null; // retried on the next call instead of failing forever
      throw e;
    });
    return this.ready;
  }

  async tryLock<T>(fn: () => Promise<T>) {
    await this.migrate();
    const client = await this.pool.connect();
    try {
      const got = await client.query('SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS ok', [this.lockKey]);
      if (!got.rows[0].ok) return { ran: false } as const;
      try {
        return { ran: true, value: await this.als.run(client, fn) } as const;
      } finally {
        await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [this.lockKey]);
      }
    } finally {
      client.release();
    }
  }

  async cursor() {
    await this.migrate();
    return Number((await this.q(`SELECT seq FROM ${this.s}.erp_feed WHERE id = 1`)).rows[0]?.seq ?? 0);
  }

  async applyPage(ops: Op[], nextSeq: number) {
    await this.migrate();
    const inLock = this.als.getStore();
    const client = inLock ?? (await this.pool.connect());
    try {
      await client.query('BEGIN');
      for (const op of ops) {
        if ('clear' in op) await client.query(`DELETE FROM ${this.s}.erp_items WHERE kind = $1`, [op.kind]);
        else if (op.value === null) await client.query(`DELETE FROM ${this.s}.erp_items WHERE kind = $1 AND key = $2`, [op.kind, op.key]);
        else await client.query(`INSERT INTO ${this.s}.erp_items (kind, key, payload, updated_at) VALUES ($1, $2, $3, now()) ON CONFLICT (kind, key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`, [op.kind, op.key, JSON.stringify(op.value)]);
      }
      await client.query(`UPDATE ${this.s}.erp_feed SET seq = $1, updated_at = now() WHERE id = 1`, [nextSeq]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      if (!inLock) client.release();
    }
  }

  async saveSweeps(sw: Sweeps) {
    await this.migrate();
    await this.q(`INSERT INTO ${this.s}.erp_sweeps (id, payload, updated_at) VALUES (1, $1, now()) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`, [JSON.stringify(sw)]);
  }

  async snapshot(): Promise<FeedSnapshot> {
    await this.migrate();
    const items = emptyItems();
    for (const r of (await this.q(`SELECT kind, key, payload FROM ${this.s}.erp_items`)).rows) items[r.kind as ItemKind]?.set(r.key, r.payload);
    const sw = (await this.q(`SELECT payload FROM ${this.s}.erp_sweeps WHERE id = 1`)).rows[0]?.payload ?? null;
    return { seq: await this.cursor(), items, sweeps: sw };
  }

  async recordRun(r: SyncRun) {
    await this.migrate();
    await this.q(`UPDATE ${this.s}.erp_feed SET last_run = $1 WHERE id = 1`, [JSON.stringify(r)]);
  }

  async lastRun(): Promise<SyncRun | null> {
    await this.migrate();
    return (await this.q(`SELECT last_run FROM ${this.s}.erp_feed WHERE id = 1`)).rows[0]?.last_run ?? null;
  }

  async close() {
    await this.pool.end();
  }
}
