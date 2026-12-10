'use strict';

/* Site health checks (src/plugins/site-health/server/checks.js), with everything they touch handed in. */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { runChecks, shopOrigin } = require('../src/plugins/site-health/server/checks');

const GOOD_ENV = {
  APP_KEYS: 'a,b', API_TOKEN_SALT: 's', ADMIN_JWT_SECRET: 's', TRANSFER_TOKEN_SALT: 's', JWT_SECRET: 's', ENCRYPTION_KEY: 's',
  DATABASE_PASSWORD: 'p', RAILWAY_ENVIRONMENT_NAME: 'staging',
  S3_ENDPOINT: 'https://bucket.test', S3_BUCKET: 'uploads', S3_ACCESS_KEY_ID: 'k', S3_SECRET_ACCESS_KEY: 's',
  WEB_REFRESH_URL: 'https://shop.test/api/cms/refresh', CMS_REFRESH_SECRET: 'refresh-secret',
};

/** A stand-in shop: refresh needs the secret; readyz answers with the given body. */
function shop({ ready = { ok: true, checks: { cms: true } }, refreshWithoutSecret = 403 } = {}) {
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    calls.push([url, init.method ?? 'GET', init.headers?.['x-cms-secret'] ? 'secret' : '', init.redirect]);
    if (url.endsWith('/api/cms/refresh')) {
      const status = init.headers?.['x-cms-secret'] === 'refresh-secret' ? 200 : init.headers?.['x-cms-secret'] ? 403 : refreshWithoutSecret;
      return new Response('{}', { status });
    }
    if (url.endsWith('/readyz')) return new Response(JSON.stringify(ready), { status: ready.ok ? 200 : 503 });
    return new Response('', { status: 404 });
  };
  return { fetchFn, calls };
}
const upload = (deleteOk = true) => ({ uploaded: [], async upload(f) { this.uploaded.push(f.hash); }, async delete() { if (!deleteOk) throw new Error('denied'); } });
const db = { raw: async () => [{}] };
const byName = (checks) => Object.fromEntries(checks.map((c) => [c.name, c.status]));

test('site health: all six pass on a good setup; no secret travels to a redirect', async () => {
  const s = shop();
  const up = upload();
  const checks = await runChecks({ env: GOOD_ENV, db, upload: up, emailProvider: 'nodemailer', fetchFn: s.fetchFn });
  assert.deepEqual(byName(checks), { Database: 'pass', Settings: 'pass', 'Photo storage': 'pass', 'CMS emails': 'pass', 'Website refresh': 'pass', Website: 'pass' });
  assert.deepEqual(up.uploaded, ['site-health-check']);
  assert.ok(s.calls.every((c) => c[3] === 'error'));
});

test('site health: the problems are named', async () => {
  const env = { ...GOOD_ENV, S3_BUCKET: '', JWT_SECRET: '' };
  const s = shop({ ready: { ok: true, checks: { cms: false } }, refreshWithoutSecret: 200 });
  const checks = await runChecks({ env, db: { raw: async () => { throw new Error('connection refused'); } }, upload: upload(), emailProvider: 'sendmail', fetchFn: s.fetchFn });
  const r = Object.fromEntries(checks.map((c) => [c.name, c]));
  assert.equal(r.Database.status, 'fail');
  assert.match(r.Database.message, /connection refused/);
  assert.equal(r.Settings.status, 'fail');
  assert.match(r.Settings.message, /JWT_SECRET is not set/);
  assert.equal(r['Photo storage'].status, 'fail'); // on Railway without a bucket
  assert.equal(r['CMS emails'].status, 'warn');
  assert.equal(r['Website refresh'].status, 'fail'); // accepted without the secret
  assert.equal(r.Website.status, 'warn'); // up, but can't read the CMS
});

test('site health: locally, no bucket is fine; a failed delete is a warning; a slow check times out', async () => {
  const local = { ...GOOD_ENV, RAILWAY_ENVIRONMENT_NAME: '', S3_ENDPOINT: '', S3_BUCKET: '', S3_ACCESS_KEY_ID: '', S3_SECRET_ACCESS_KEY: '' };
  let checks = await runChecks({ env: local, db, upload: upload(), emailProvider: 'sendmail', fetchFn: shop().fetchFn });
  assert.equal(byName(checks)['Photo storage'], 'warn');
  // On Railway, a volume holding the uploads passes in place of a bucket.
  const volume = { ...local, RAILWAY_ENVIRONMENT_NAME: 'staging', RAILWAY_VOLUME_MOUNT_PATH: '/app/apps/cms/public/uploads' };
  checks = await runChecks({ env: volume, db, upload: upload(), emailProvider: 'sendmail', fetchFn: shop().fetchFn });
  assert.equal(byName(checks)['Photo storage'], 'pass');
  checks = await runChecks({ env: GOOD_ENV, db, upload: upload(false), emailProvider: 'sendmail', fetchFn: shop().fetchFn });
  assert.equal(byName(checks)['Photo storage'], 'warn');
  checks = await runChecks({ env: GOOD_ENV, db: { raw: () => new Promise(() => {}) }, upload: upload(), emailProvider: 'sendmail', fetchFn: shop().fetchFn }, 50);
  assert.equal(byName(checks).Database, 'fail');
});

test('site health: the shop address comes from the refresh URL, else the public URL', () => {
  assert.equal(shopOrigin({ WEB_REFRESH_URL: 'https://shop.test/api/cms/refresh' }), 'https://shop.test');
  assert.equal(shopOrigin({ SHOP_PUBLIC_URL: 'https://www.shop.test/' }), 'https://www.shop.test');
  assert.equal(shopOrigin({ WEB_REFRESH_URL: 'not a url' }), '');
});
