// @ts-ignore The pg runtime dependency does not ship TypeScript declarations.
import pg from 'pg';

/*
 * One login per service on the shared Postgres (as Dose does): the CMS gets its own login that owns only Strapi's tables
 * (schema "public"); commerce and the sync worker share a login that owns only the shop's tables (schema "shop"). The web
 * server has none. Neither login can read the other's tables. Run once, from inside Railway's private network, as a
 * pre-deploy step with the database owner's address:
 *   DB_ADMIN_URL      the Postgres service's own DATABASE_URL (superuser)
 *   CMS_DB_PASSWORD   password for the login "boolos_cms"
 *   SHOP_DB_PASSWORD  password for the login "boolos_shop"
 * Safe to run again: it only creates what is missing and resets the two passwords. Prints counts, never a password.
 */
const admin = process.env.DB_ADMIN_URL ?? '';
const cmsPw = process.env.CMS_DB_PASSWORD ?? '';
const shopPw = process.env.SHOP_DB_PASSWORD ?? '';
if (!admin || cmsPw.length < 24 || shopPw.length < 24) throw new Error('db-logins: DB_ADMIN_URL, CMS_DB_PASSWORD and SHOP_DB_PASSWORD (24+ characters) are required');

const LOGINS = { boolos_cms: { password: cmsPw, schema: 'public' }, boolos_shop: { password: shopPw, schema: 'shop' } } as const;

const c = new pg.Client({ connectionString: admin });
await c.connect();
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
try {
  const db = (await c.query('select current_database() d')).rows[0].d as string;
  await c.query('begin');
  for (const [role, { password }] of Object.entries(LOGINS)) {
    const exists = (await c.query('select 1 from pg_roles where rolname = $1', [role])).rowCount;
    await c.query(`${exists ? 'alter' : 'create'} role ${role} with login nosuperuser nocreatedb nocreaterole password ${lit(password)}`);
  }
  await c.query('create schema if not exists shop');
  for (const [role, { schema }] of Object.entries(LOGINS)) {
    await c.query(`alter schema ${schema} owner to ${role}`);
    // Tables, views and stand-alone sequences (a table's own sequences move with it).
    const objs = (await c.query(
      `select c.relname, c.relkind from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = $1 and c.relkind in ('r','p','v','m','S','f')
         and not (c.relkind = 'S' and exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype in ('a','i')))`,
      [schema],
    )).rows as { relname: string; relkind: string }[];
    for (const o of objs) {
      const kind = o.relkind === 'S' ? 'sequence' : o.relkind === 'v' ? 'view' : o.relkind === 'm' ? 'materialized view' : o.relkind === 'f' ? 'foreign table' : 'table';
      await c.query(`alter ${kind} ${schema}."${o.relname.replace(/"/g, '""')}" owner to ${role}`);
    }
    await c.query(`revoke all on schema ${schema} from public`);
    console.log(JSON.stringify({ event: 'db_login_ready', role, schema, objects: objs.length }));
  }
  // Only the two logins (and the owner) may connect; the shop login may create its own schema on a fresh database.
  await c.query(`revoke connect on database "${db}" from public`);
  await c.query(`grant connect on database "${db}" to boolos_cms, boolos_shop`);
  await c.query(`grant create on database "${db}" to boolos_shop`);
  await c.query('commit');
} catch (err) {
  await c.query('rollback').catch(() => {});
  throw err;
} finally {
  await c.end();
}
