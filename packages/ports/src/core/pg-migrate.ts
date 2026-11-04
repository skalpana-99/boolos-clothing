import type pg from 'pg';

/**
 * Run a store's table setup (CREATE ... IF NOT EXISTS) under a transaction advisory lock, one copy of the shop at a
 * time. Postgres's IF NOT EXISTS is not safe when two sessions run it at once: two copies starting together would see
 * one fail on a duplicate key in pg_namespace or pg_type. The lock is per schema and ends with the transaction.
 */
export async function migrateUnderLock(pool: pg.Pool, schema: string, sql: string): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`surge-migrate:${schema}`]);
    await client.query(sql);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
