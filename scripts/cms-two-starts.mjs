#!/usr/bin/env node
/*
 * Starts the CMS twice on a throw-away database and checks it after each start: the first start on an empty
 * database (as on a fresh deploy) and a restart on the same data. After each start: anonymous visitors read and
 * write nothing, the first admin (from BOOTSTRAP_ADMIN_*) signs in, uploads of HTML (also renamed) are refused.
 * After the restart: still one admin, and the sample pages and policies were not created twice.
 *
 * Needs the local Postgres (docker compose up -d db) and its password in the environment, as the CMS does:
 *   node --env-file=.env scripts/cms-two-starts.mjs        (or under `vault run --` when .env holds references)
 * Takes a few minutes (the admin panel is built on each start). The database is dropped afterwards.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const cms = resolve(import.meta.dirname, '..', 'apps', 'cms');
const pg = createRequire(resolve(cms, 'package.json'))('pg');
const port = 13370 + Math.floor(Math.random() * 20); // Windows reserves 1337
const base = `http://127.0.0.1:${port}`;
const dbName = `cms_two_starts_${randomBytes(3).toString('hex')}`;
const rand = (n = 24) => randomBytes(n).toString('base64url');
const admin = { email: `two-starts-${randomBytes(4).toString('hex')}@example.test`, password: `Ts${rand(12)}9a` };
const conn = {
  host: process.env.DATABASE_HOST || '127.0.0.1',
  port: Number(process.env.DATABASE_PORT || 55435),
  user: process.env.DATABASE_USERNAME || 'cms',
  password: process.env.DATABASE_PASSWORD,
};
if (!conn.password) {
  console.error('DATABASE_PASSWORD is not set: run with the CMS settings (see the top of this file).');
  process.exit(1);
}

async function sql(text) {
  const c = new pg.Client({ ...conn, database: 'postgres', connectionTimeoutMillis: 3000 });
  await c.connect();
  try { await c.query(text); } finally { await c.end(); }
}

// Throw-away settings: nothing from the real CMS but the database login, so no bucket, refresh or mail is touched.
const env = {
  ...process.env,
  NODE_ENV: 'development',
  HOST: '127.0.0.1', PORT: String(port),
  DATABASE_URL: '', DATABASE_HOST: conn.host, DATABASE_PORT: String(conn.port), DATABASE_NAME: dbName, DATABASE_USERNAME: conn.user,
  APP_KEYS: [rand(), rand()].join(','), API_TOKEN_SALT: rand(), ADMIN_JWT_SECRET: rand(), TRANSFER_TOKEN_SALT: rand(), JWT_SECRET: rand(), ENCRYPTION_KEY: rand(),
  BOOTSTRAP_ADMIN_EMAIL: admin.email, BOOTSTRAP_ADMIN_PASSWORD: admin.password,
  S3_ENDPOINT: '', S3_BUCKET: '', S3_ACCESS_KEY_ID: '', S3_SECRET_ACCESS_KEY: '',
  WEB_REFRESH_URL: '', CMS_REFRESH_SECRET: '', RAILWAY_ENVIRONMENT_NAME: '', SEED_ON_BOOT: '',
};

function start() {
  const child = spawn(process.execPath, [resolve(cms, '../../node_modules/@strapi/strapi/bin/strapi.js'), 'develop', '--no-watch-admin'], { cwd: cms, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  const up = new Promise((ok, fail) => {
    const timer = setInterval(async () => {
      if (child.exitCode !== null) { clearInterval(timer); fail(new Error(`the CMS stopped:\n${log.slice(-2000)}`)); return; }
      try { await fetch(`${base}/_health`); clearInterval(timer); ok(); } catch { /* not yet */ }
    }, 2000);
    setTimeout(() => { clearInterval(timer); fail(new Error(`no start within 6 minutes:\n${log.slice(-2000)}`)); }, 6 * 60_000);
  });
  return { child, up, log: () => log };
}

function stop(child) {
  if (child.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill('SIGTERM');
}

async function check() {
  const json = { 'content-type': 'application/json' };
  const out = {
    anonymousRead: (await fetch(`${base}/api/pages`)).status,
    anonymousWrite: (await fetch(`${base}/api/pages`, { method: 'POST', headers: json, body: '{"data":{}}' })).status,
  };
  const login = await fetch(`${base}/admin/login`, { method: 'POST', headers: json, body: JSON.stringify(admin) });
  out.adminSignIn = login.status;
  const body = await login.json();
  if (login.status !== 200) out.signInError = body.error?.message;
  const h = { authorization: `Bearer ${body.data?.token}` };
  out.admins = (await (await fetch(`${base}/admin/users?pageSize=100`, { headers: h })).json()).data?.pagination?.total;
  for (const uid of ['api::page.page', 'api::policy.policy', 'api::collection-setting.collection-setting', 'api::category-setting.category-setting']) {
    out[uid] = (await (await fetch(`${base}/content-manager/collection-types/${uid}?pageSize=1`, { headers: h })).json()).pagination?.total;
  }
  // The sample pages (home, about, FAQ, size guide, contact, track order) arrive as blocks, the about photo with them.
  const pages = (await (await fetch(`${base}/content-manager/collection-types/api::page.page?pageSize=10`, { headers: h })).json()).results ?? [];
  for (const p of pages) {
    const full = (await (await fetch(`${base}/content-manager/collection-types/api::page.page/${p.documentId}`, { headers: h })).json()).data;
    out[`blocks:${p.slug}`] = full?.blocks?.map((b) => b.__component.replace('blocks.', '')).join(',');
  }
  out.uploads = (await (await fetch(`${base}/upload/files?pageSize=10`, { headers: h })).json()).pagination?.total;
  // The parts on every page arrive with the shop's own wording.
  const single = async (uid) => (await (await fetch(`${base}/content-manager/single-types/${uid}`, { headers: h })).json()).data;
  out.menu = (await single('api::navigation.navigation'))?.menu?.map((m) => m.label).join(',');
  out.helpCard = (await single('api::help-card.help-card'))?.heading;
  out.basketCheckout = (await single('api::basket-wording.basket-wording'))?.checkoutLabel;
  const upload = async (type, name) => {
    const form = new FormData();
    form.append('files', new Blob(['<html><script>alert(1)</script></html>'], { type }), name);
    return (await fetch(`${base}/upload`, { method: 'POST', headers: h, body: form })).status;
  };
  const health = await fetch(`${base}/site-health/checks`, { headers: h });
  out.siteHealth = health.status === 200 ? (await health.json()).checks.map((c) => `${c.name}: ${c.status}`) : health.status;
  out.siteHealthAnonymous = (await fetch(`${base}/site-health/checks`)).status;
  out.uploadHtml = await upload('text/html', 'page.html');
  out.uploadHtmlAsPng = await upload('image/png', 'renamed.png');
  // An SVG drawing is accepted, stored cleaned: no script or event handler survives.
  {
    const form = new FormData();
    form.append('files', new Blob(['<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><circle cx="5" cy="5" r="4"/></svg>'], { type: 'image/svg+xml' }), 'logo.svg');
    const r = await fetch(`${base}/upload`, { method: 'POST', headers: h, body: form });
    out.uploadSvg = r.status;
    const saved = r.ok ? (await r.json())[0] : null;
    const stored = saved ? await (await fetch(saved.url.startsWith('http') ? saved.url : `${base}${saved.url}`)).text() : '';
    out.svgStoredClean = !!saved && stored.includes('<circle') && !/alert|onload|<script/i.test(stored);
    if (saved) await fetch(`${base}/upload/files/${saved.id}`, { method: 'DELETE', headers: h }); // keep the upload count for the restart check
  }
  return out;
}

const problems = [];
const expect = (what, ok) => { if (!ok) problems.push(what); };
await sql(`CREATE DATABASE ${dbName}`);
const runs = [];
try {
  for (const name of ['first start', 'restart']) {
    const cms1 = start();
    try {
      await cms1.up;
      const r = await check();
      runs.push(r);
      console.log(`${name}: ${JSON.stringify(r)}`);
      expect(`${name}: anonymous read refused`, [401, 403].includes(r.anonymousRead));
      expect(`${name}: anonymous write refused`, [401, 403, 405].includes(r.anonymousWrite));
      expect(`${name}: first admin signs in`, r.adminSignIn === 200);
      expect(`${name}: one admin`, r.admins === 1);
      expect(`${name}: site health runs its 6 checks`, Array.isArray(r.siteHealth) && r.siteHealth.length === 6);
      expect(`${name}: site health refused without sign-in`, r.siteHealthAnonymous === 401);
      expect(`${name}: HTML upload refused`, r.uploadHtml >= 400 && r.uploadHtml < 500);
      expect(`${name}: renamed HTML upload refused`, r.uploadHtmlAsPng >= 400 && r.uploadHtmlAsPng < 500);
      expect(`${name}: SVG upload accepted and stored cleaned`, r.uploadSvg < 300 && r.svgStoredClean);
    } finally {
      stop(cms1.child);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  expect('sample home page has its outfit block', runs[0]['blocks:home'] === 'shop-the-look');
  expect('sample about page has its 3 blocks', runs[0]['blocks:about'] === 'wide-image,intro,small-print');
  expect('sample FAQ page has its header, 3 FAQ groups and help card', runs[0]['blocks:faq'] === 'page-header,faq,faq,faq,help-card');
  expect('sample size guide page has fit advice', runs[0]['blocks:size-guide'] === 'page-header,rich-text,help-card');
  expect('sample contact page', runs[0]['blocks:contact'] === 'page-header,contact-cards,contact-form');
  expect('sample track order page', runs[0]['blocks:track-order'] === 'page-header,track-order-form');
  expect('the 4 sample policies', runs[0]['api::policy.policy'] === 4);
  expect('restart: the about photo is not uploaded twice', runs[1].uploads === runs[0].uploads);
  expect('sample header menu uses Boolos links', runs[0].menu === 'Shop,Women,Men,Accessories,Offers,About');
  expect('sample help card and basket words are there', runs[0].helpCard === 'Need help?' && runs[0].basketCheckout === 'Checkout');
  expect('sample Innerwear Deals page', runs[0]['blocks:innerwear-deals'] === 'page-header,deal-sections');
  expect('sample collection settings for Boolos', runs[0]['api::collection-setting.collection-setting'] === 8);
  expect('sample category settings for Boolos', runs[0]['api::category-setting.category-setting'] === 4);
  for (const uid of ['api::page.page', 'api::policy.policy', 'api::collection-setting.collection-setting', 'api::category-setting.category-setting']) {
    expect(`${uid}: counted after each start`, Number.isInteger(runs[0][uid]) && Number.isInteger(runs[1][uid]));
    expect(`restart: ${uid} not created twice`, runs[1][uid] === runs[0][uid]);
  }
} catch (err) {
  problems.push(err.message);
} finally {
  await sql(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`).catch((err) => problems.push(`dropping ${dbName}: ${err.message}`));
}
if (problems.length) {
  console.error(`FAILED:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('passed: both starts are fine');
// A stopped CMS can leave a pipe open on Windows, which would keep this script running after it passed.
process.exit(0);
