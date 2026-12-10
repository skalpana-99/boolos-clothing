import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';
import { migrateUnderLock } from './pg-migrate.ts';
import type {
  AccountSetupRecord,
  AddressRecord,
  CartRecord,
  CustomerSyncRecord,
  CustomerRecord,
  EmailVerificationRecord,
  HoldRecord,
  LoginAttemptRecord,
  OrderRecord,
  PasswordResetRecord,
  QuoteRecord,
  SessionRecord,
  SignInCodeRecord,
  Store,
} from './store.ts';

/*
 * Shopper state in the site's own Postgres (the ERP never holds carts or sessions).
 * Tables live in their own schema (`shop` by default), apart from Strapi's tables in the same database.
 * Each record is stored as JSON next to the few columns the queries need, so the store mirrors MemoryStore.
 * `withLock` uses a Postgres advisory lock, so two servers cannot hand out the same last items at once.
 */

const SCHEMA_NAME = /^[a-z_][a-z0-9_]{0,40}$/;

export class PgStore implements Store {
  private pool: pg.Pool;
  private s: string;
  private ready: Promise<void> | null = null;
  /** Inside withLock, every query runs on the locked connection, in its transaction (never a second pool client). */
  private als = new AsyncLocalStorage<pg.PoolClient>();

  private q(sql: string, params: unknown[] = []) {
    return (this.als.getStore() ?? this.pool).query(sql, params);
  }

  constructor(opts: { connectionString: string; schema?: string; ssl?: boolean; max?: number }) {
    const schema = opts.schema ?? 'shop';
    if (!SCHEMA_NAME.test(schema)) throw new Error('PgStore: schema must be a plain lower-case name');
    this.s = schema;
    this.pool = new pg.Pool({ connectionString: opts.connectionString, max: opts.max ?? 5, connectionTimeoutMillis: 10_000, ssl: opts.ssl ? { rejectUnauthorized: true } : undefined });
  }

  /** Create the tables if they are missing. Safe to run on every start. */
  migrate(): Promise<void> {
    this.ready ??= (async () => {
      const s = this.s;
      await migrateUnderLock(this.pool, s, `
        CREATE SCHEMA IF NOT EXISTS ${s};
        CREATE TABLE IF NOT EXISTS ${s}.sessions (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
        ALTER TABLE ${s}.sessions ADD COLUMN IF NOT EXISTS customer_id text;
        CREATE INDEX IF NOT EXISTS sessions_customer ON ${s}.sessions (customer_id) WHERE customer_id IS NOT NULL;
        UPDATE ${s}.sessions SET customer_id = data->>'customerId' WHERE customer_id IS NULL AND data->>'customerId' IS NOT NULL;
        CREATE TABLE IF NOT EXISTS ${s}.carts (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
        CREATE TABLE IF NOT EXISTS ${s}.holds (cart_id text PRIMARY KEY, data jsonb NOT NULL, expires_at timestamptz NOT NULL);
        CREATE INDEX IF NOT EXISTS holds_expires ON ${s}.holds (expires_at);
        CREATE TABLE IF NOT EXISTS ${s}.quotes (id text PRIMARY KEY, data jsonb NOT NULL, expires_at timestamptz NOT NULL);
        CREATE TABLE IF NOT EXISTS ${s}.orders (id text PRIMARY KEY, data jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
        CREATE SEQUENCE IF NOT EXISTS ${s}.order_seq START 10001;
        CREATE UNIQUE INDEX IF NOT EXISTS orders_number ON ${s}.orders ((data->>'number'));
        CREATE INDEX IF NOT EXISTS orders_customer ON ${s}.orders ((data->>'customerId'), created_at DESC);
        CREATE INDEX IF NOT EXISTS orders_status ON ${s}.orders ((data->>'status'), created_at);
        CREATE TABLE IF NOT EXISTS ${s}.sign_in_codes (email text PRIMARY KEY, data jsonb NOT NULL);
        CREATE TABLE IF NOT EXISTS ${s}.customers (id text PRIMARY KEY, email text NOT NULL UNIQUE, data jsonb NOT NULL);
        ALTER TABLE ${s}.customers ADD COLUMN IF NOT EXISTS phone text;
        CREATE UNIQUE INDEX IF NOT EXISTS customers_phone ON ${s}.customers (phone) WHERE phone IS NOT NULL;
        CREATE TABLE IF NOT EXISTS ${s}.login_attempts (key text PRIMARY KEY, data jsonb NOT NULL);
        CREATE TABLE IF NOT EXISTS ${s}.password_resets (token_hash text PRIMARY KEY, customer_id text NOT NULL, data jsonb NOT NULL, expires_at timestamptz NOT NULL);
        CREATE INDEX IF NOT EXISTS password_resets_customer ON ${s}.password_resets (customer_id);
        CREATE TABLE IF NOT EXISTS ${s}.email_verifications (token_hash text PRIMARY KEY, customer_id text NOT NULL, data jsonb NOT NULL, expires_at timestamptz NOT NULL);
        CREATE INDEX IF NOT EXISTS email_verifications_customer ON ${s}.email_verifications (customer_id);
        CREATE TABLE IF NOT EXISTS ${s}.account_setups (token_hash text PRIMARY KEY, customer_id text NOT NULL, data jsonb NOT NULL, expires_at timestamptz NOT NULL);
        CREATE INDEX IF NOT EXISTS account_setups_customer ON ${s}.account_setups (customer_id);
        CREATE TABLE IF NOT EXISTS ${s}.addresses (id text PRIMARY KEY, customer_id text NOT NULL, data jsonb NOT NULL, created_at timestamptz NOT NULL);
        CREATE INDEX IF NOT EXISTS addresses_customer ON ${s}.addresses (customer_id, created_at);
        CREATE TABLE IF NOT EXISTS ${s}.customer_sync (customer_id text PRIMARY KEY, data jsonb NOT NULL, due_at timestamptz);
        CREATE INDEX IF NOT EXISTS customer_sync_due ON ${s}.customer_sync (due_at) WHERE due_at IS NOT NULL;
      `);
    })().catch((e) => {
      this.ready = null; // retried on the next call instead of failing forever
      throw e;
    });
    return this.ready;
  }

  close() {
    return this.pool.end();
  }

  private async one<T>(sql: string, params: unknown[]): Promise<T | null> {
    await this.migrate();
    const r = await this.q(sql, params);
    return (r.rows[0]?.data as T) ?? null;
  }

  private async put(table: string, key: string, id: string, data: unknown, extra: Record<string, unknown> = {}) {
    await this.migrate();
    const cols = [key, 'data', ...Object.keys(extra)];
    const vals = [id, JSON.stringify(data), ...Object.values(extra)];
    const set = cols.slice(1).map((c) => `${c} = EXCLUDED.${c}`).join(', ');
    await this.q(
      `INSERT INTO ${this.s}.${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) ON CONFLICT (${key}) DO UPDATE SET ${set}`,
      vals,
    );
  }

  getSession(id: string) { return this.one<SessionRecord>(`SELECT data FROM ${this.s}.sessions WHERE id = $1`, [id]); }
  saveSession(r: SessionRecord) { return this.put('sessions', 'id', r.id, r, { updated_at: new Date(), customer_id: r.customerId ?? null }); }
  async signOutOtherSessions(customerId: string, keepSessionId: string) {
    await this.migrate();
    const r = await this.q(
      `UPDATE ${this.s}.sessions SET data = jsonb_set(data, '{customerId}', 'null'::jsonb), customer_id = NULL, updated_at = now() WHERE customer_id = $1 AND id <> $2`,
      [customerId, keepSessionId],
    );
    return r.rowCount ?? 0;
  }
  getCart(id: string) { return this.one<CartRecord>(`SELECT data FROM ${this.s}.carts WHERE id = $1`, [id]); }
  saveCart(r: CartRecord) { return this.put('carts', 'id', r.id, r, { updated_at: new Date() }); }

  async activeHolds(now: Date) {
    await this.migrate();
    const r = await this.q(`SELECT data FROM ${this.s}.holds WHERE expires_at > $1`, [now]);
    return r.rows.map((x) => x.data as HoldRecord);
  }
  saveHold(h: HoldRecord) { return this.put('holds', 'cart_id', h.cartId, h, { expires_at: new Date(h.expiresAt) }); }
  async releaseHold(cartId: string) {
    await this.migrate();
    await this.q(`DELETE FROM ${this.s}.holds WHERE cart_id = $1`, [cartId]);
  }

  getQuote(id: string) { return this.one<QuoteRecord>(`SELECT data FROM ${this.s}.quotes WHERE id = $1`, [id]); }
  saveQuote(q: QuoteRecord) { return this.put('quotes', 'id', q.quoteId, q, { expires_at: new Date(q.expiresAt) }); }
  getOrder(id: string) { return this.one<OrderRecord>(`SELECT data FROM ${this.s}.orders WHERE id = $1`, [id]); }
  saveOrder(o: OrderRecord) { return this.put('orders', 'id', o.orderId, o); }
  getOrderByNumber(number: string) { return this.one<OrderRecord>(`SELECT data FROM ${this.s}.orders WHERE data->>'number' = $1`, [number]); }
  async listOrdersByCustomer(customerId: string, limit: number) {
    await this.migrate();
    const r = await this.q(`SELECT data FROM ${this.s}.orders WHERE data->>'customerId' = $1 ORDER BY created_at DESC LIMIT $2`, [customerId, limit]);
    return r.rows.map((x) => x.data as OrderRecord);
  }
  async ordersToSettle(lateSince: Date, limit: number) {
    await this.migrate();
    const r = await this.q(
      `SELECT data FROM ${this.s}.orders WHERE data->>'status' IN ('awaiting_payment', 'paid') OR (data->>'status' IN ('declined', 'expired') AND created_at > $1) ORDER BY created_at LIMIT $2`,
      [lateSince, limit],
    );
    return r.rows.map((x) => x.data as OrderRecord);
  }
  async nextOrderSeq() {
    await this.migrate();
    const r = await this.q(`SELECT nextval('${this.s}.order_seq') AS n`);
    return Number(r.rows[0].n);
  }

  getSignInCode(email: string) { return this.one<SignInCodeRecord>(`SELECT data FROM ${this.s}.sign_in_codes WHERE email = $1`, [email]); }
  saveSignInCode(r: SignInCodeRecord) { return this.put('sign_in_codes', 'email', r.email, r); }
  async deleteSignInCode(email: string) {
    await this.migrate();
    await this.q(`DELETE FROM ${this.s}.sign_in_codes WHERE email = $1`, [email]);
  }

  getCustomerByEmail(email: string) { return this.one<CustomerRecord>(`SELECT data FROM ${this.s}.customers WHERE email = $1`, [email]); }
  getCustomerByPhone(phone: string) { return this.one<CustomerRecord>(`SELECT data FROM ${this.s}.customers WHERE phone = $1`, [phone]); }
  getCustomer(id: string) { return this.one<CustomerRecord>(`SELECT data FROM ${this.s}.customers WHERE id = $1`, [id]); }
  saveCustomer(c: CustomerRecord) { return this.put('customers', 'id', c.id, c, { email: c.email, phone: c.phone ?? null }); }

  getLoginAttempts(key: string) { return this.one<LoginAttemptRecord>(`SELECT data FROM ${this.s}.login_attempts WHERE key = $1`, [key]); }
  saveLoginAttempts(r: LoginAttemptRecord) { return this.put('login_attempts', 'key', r.key, r); }
  getPasswordReset(tokenHash: string) { return this.one<PasswordResetRecord>(`SELECT data FROM ${this.s}.password_resets WHERE token_hash = $1`, [tokenHash]); }
  savePasswordReset(r: PasswordResetRecord) {
    return this.put('password_resets', 'token_hash', r.tokenHash, r, { customer_id: r.customerId, expires_at: new Date(r.expiresAt) });
  }

  getEmailVerification(tokenHash: string) {
    return this.one<EmailVerificationRecord>(`SELECT data FROM ${this.s}.email_verifications WHERE token_hash = $1`, [tokenHash]);
  }
  saveEmailVerification(r: EmailVerificationRecord) {
    return this.put('email_verifications', 'token_hash', r.tokenHash, r, { customer_id: r.customerId, expires_at: new Date(r.expiresAt) });
  }

  getAccountSetup(tokenHash: string) {
    return this.one<AccountSetupRecord>(`SELECT data FROM ${this.s}.account_setups WHERE token_hash = $1`, [tokenHash]);
  }
  saveAccountSetup(r: AccountSetupRecord) {
    return this.put('account_setups', 'token_hash', r.tokenHash, r, { customer_id: r.customerId, expires_at: new Date(r.expiresAt) });
  }
  async endAccountSetups(customerId: string, at: string) {
    await this.migrate();
    const r = await this.q(
      `UPDATE ${this.s}.account_setups SET data = jsonb_set(data, '{usedAt}', to_jsonb($2::text)) WHERE customer_id = $1 AND data->>'usedAt' IS NULL`,
      [customerId, at],
    );
    return r.rowCount ?? 0;
  }

  async listAddresses(customerId: string) {
    await this.migrate();
    const r = await this.q(`SELECT data FROM ${this.s}.addresses WHERE customer_id = $1 ORDER BY created_at, id`, [customerId]);
    return r.rows.map((x) => x.data as AddressRecord);
  }
  getAddress(id: string) { return this.one<AddressRecord>(`SELECT data FROM ${this.s}.addresses WHERE id = $1`, [id]); }
  saveAddress(a: AddressRecord) { return this.put('addresses', 'id', a.id, a, { customer_id: a.customerId, created_at: new Date(a.createdAt) }); }
  async deleteAddress(id: string) {
    await this.migrate();
    await this.q(`DELETE FROM ${this.s}.addresses WHERE id = $1`, [id]);
  }

  getCustomerSync(customerId: string) { return this.one<CustomerSyncRecord>(`SELECT data FROM ${this.s}.customer_sync WHERE customer_id = $1`, [customerId]); }
  saveCustomerSync(r: CustomerSyncRecord) { return this.put('customer_sync', 'customer_id', r.customerId, r, { due_at: r.dueAt ? new Date(r.dueAt) : null }); }
  async dueCustomerSyncs(now: Date, limit: number) {
    await this.migrate();
    const r = await this.q(`SELECT data FROM ${this.s}.customer_sync WHERE due_at IS NOT NULL AND due_at <= $1 ORDER BY due_at LIMIT $2`, [now, limit]);
    return r.rows.map((x) => x.data as CustomerSyncRecord);
  }

  runOutsideLock<T>(fn: () => T): T {
    return this.als.exit(fn);
  }

  /**
   * Run `fn` while holding a database-wide lock named `name` (on every server), inside one transaction on one
   * connection: fn's queries use that same connection, so the pool can never run dry while waiting for the lock.
   */
  async withLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
    await this.migrate();
    const key = `${this.s}:${name}`;
    const current = this.als.getStore();
    if (current) {
      // Already inside a lock: take this one on the same connection and transaction (released at commit).
      await current.query('SELECT pg_advisory_xact_lock(hashtext($1))', [key]);
      return fn();
    }
    const client = await this.pool.connect();
    let broken = false;
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL lock_timeout = '10s'");
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [key]);
      const result = await this.als.run(client, fn);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {
        broken = true;
      });
      throw err;
    } finally {
      client.release(broken);
    }
  }
}
