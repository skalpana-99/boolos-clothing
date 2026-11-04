#!/usr/bin/env node
/*
 * Writes a local .env with fresh random secrets, for running the site on this PC.
 * It never overwrites an existing .env (pass --force to replace it). .env is git-ignored.
 * On Railway the same names are set as variables by the spin-up script instead.
 *
 *   node scripts/make-env.mjs [--force] [--out path]
 *   node scripts/make-env.mjs --add-missing     adds only the names .env does not have yet; never changes a value
 */
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const secret = (bytes = 32) => randomBytes(bytes).toString('base64url');

/** Every secret a site needs, freshly made. The site generator uses this too. */
export function freshSecrets() {
  return {
    DATABASE_PASSWORD: secret(24),
    APP_KEYS: [secret(), secret(), secret(), secret()].join(','),
    API_TOKEN_SALT: secret(),
    ADMIN_JWT_SECRET: secret(),
    TRANSFER_TOKEN_SALT: secret(),
    JWT_SECRET: secret(),
    ENCRYPTION_KEY: secret(),
    SESSION_SECRET: secret(),
    PORTS_SECRET: secret(),
    CMS_REFRESH_SECRET: secret(),
    STATS_TOKEN: secret(),
    DEV_TAG_SECRET: secret(),
    DASHBOARD_API_TOKEN: secret(),
  };
}

/**
 * Secrets only the template's shared local services need (never a merchant site's): Umami analytics and the
 * local ERPNext for the connector (infra/erpnext).
 */
export function factorySecrets() {
  return {
    UMAMI_DB_PASSWORD: secret(24),
    UMAMI_APP_SECRET: secret(),
    UMAMI_ADMIN_PASSWORD: secret(18),
    ERP_DB_ROOT_PASSWORD: secret(24),
    ERP_ADMIN_PASSWORD: secret(18),
    ERP_CACHE_PASSWORD: secret(24),
    // The connector's API user on the local ERPNext (the setup sets these on the user; ERPNext stores the secret encrypted).
    ERP_LOCAL_API_KEY: randomBytes(8).toString('hex'),
    ERP_LOCAL_API_SECRET: randomBytes(16).toString('hex'),
  };
}

export function envFileText(values = { ...freshSecrets(), ...factorySecrets() }) {
  for (const [k, v] of Object.entries(values)) {
    if (/[\r\n]/.test(String(v))) throw new Error(`${k} has a line break; .env values must be one line`);
  }
  const lines = Object.entries(values).map(([k, v]) => `${k}=${v}`);
  // The dashboard and site registry live in the local Postgres (same password as the CMS database).
  if (values.DATABASE_PASSWORD && !values.WEB_PORT) lines.push(`REGISTRY_DATABASE_URL=postgres://cms:${values.DATABASE_PASSWORD}@127.0.0.1:55432/cms`);
  return ['# Local secrets, made by scripts/make-env.mjs. Never commit this file.', ...lines, ''].join('\n');
}

// Run as a script (not when imported).
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : '.env';
  if (args.includes('--add-missing')) {
    const have = existsSync(out) ? readFileSync(out, 'utf8') : '';
    const missing = Object.entries({ ...freshSecrets(), ...factorySecrets() }).filter(([k]) => !new RegExp(`^${k}=`, 'm').test(have));
    const lines = missing.map(([k, v]) => `${k}=${v}\n`).join('');
    if (missing.length) appendFileSync(out, (have && !have.endsWith('\n') ? '\n' : '') + lines, { mode: 0o600 });
    console.log(missing.length ? `Added ${missing.map(([k]) => k).join(', ')} to ${out}.` : `${out} already has every name.`);
    process.exit(0);
  }
  if (existsSync(out) && !force) {
    console.log(`${out} already exists; keeping it. Use --force to replace it (the local database password then changes too).`);
    process.exit(0);
  }
  writeFileSync(out, envFileText(), { mode: 0o600 });
  console.log(`Wrote ${out} with fresh secrets.`);
}
