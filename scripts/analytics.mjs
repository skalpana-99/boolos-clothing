#!/usr/bin/env node
/*
 * The shared Umami (infra/analytics). Talks only to the Umami address in UMAMI_URL (default http://127.0.0.1:4500).
 *
 *   node scripts/analytics.mjs setup                     replace Umami's default admin password with UMAMI_ADMIN_PASSWORD
 *   node scripts/analytics.mjs add-site <site-id> [domain]
 *                                                         register a site (once; repeat = same id) and print the
 *                                                         ANALYTICS_* lines for that site's .env
 *
 * Secrets come from the environment or the template's .env (make-env.mjs --add-missing). Nothing is printed but ids.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const fromEnv = (name) => {
  if (process.env[name]) return process.env[name];
  const file = join(root, '.env');
  return existsSync(file) ? readFileSync(file, 'utf8').match(new RegExp(`^${name}=(.+)$`, 'm'))?.[1]?.trim() : undefined;
};
const base = (fromEnv('UMAMI_URL') ?? 'http://127.0.0.1:4500').replace(/\/+$/, '');
const password = fromEnv('UMAMI_ADMIN_PASSWORD');
if (!password) {
  console.error('UMAMI_ADMIN_PASSWORD is not set: run node scripts/make-env.mjs --add-missing');
  process.exit(2);
}

async function api(path, { token, body, method = body ? 'POST' : 'GET' } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

const login = async (pw) => {
  const r = await api('/api/auth/login', { body: { username: 'admin', password: pw } });
  return r.ok ? r.data.token : null;
};

async function setup() {
  if (await login(password)) return console.log('Umami admin already uses UMAMI_ADMIN_PASSWORD.');
  const token = await login('umami');
  if (!token) throw new Error('cannot sign in to Umami as admin with either the default or UMAMI_ADMIN_PASSWORD');
  const r = await api('/api/me/password', { token, body: { currentPassword: 'umami', newPassword: password } });
  if (!r.ok) throw new Error(`Umami refused the password change (${r.status})`);
  if (!(await login(password))) throw new Error('password change did not take');
  console.log('Umami default admin password replaced (user "admin"; the password is UMAMI_ADMIN_PASSWORD in .env).');
}

async function addSite(id, domain) {
  if (!/^[a-z][a-z0-9-]{1,38}[a-z0-9]$/.test(id ?? '')) throw new Error('usage: add-site <site-id> [domain]');
  const token = await login(password);
  if (!token) throw new Error('cannot sign in to Umami: run `node scripts/analytics.mjs setup` first');
  const list = await api('/api/websites?pageSize=500', { token });
  const rows = list.data.data ?? list.data ?? [];
  let site = rows.find((w) => w.name === id);
  if (!site) {
    const r = await api('/api/websites', { token, body: { name: id, domain: domain ?? `${id}.local` } });
    if (!r.ok) throw new Error(`Umami refused the new website (${r.status}${r.status === 400 ? ": the domain must be a host name, not an IP address" : ""})`);
    site = r.data;
  }
  console.log(`# ${id} in Umami. Put these in the site's .env (or its Railway variables):`);
  console.log(`ANALYTICS_URL=${base}`);
  console.log(`ANALYTICS_WEBSITE_ID=${site.id}`);
}

const [cmd, ...rest] = process.argv.slice(2);
try {
  if (cmd === 'setup') await setup();
  else if (cmd === 'add-site') await addSite(rest[0], rest[1]);
  else { console.error('usage: node scripts/analytics.mjs setup | add-site <site-id> [domain]'); process.exitCode = 2; }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
