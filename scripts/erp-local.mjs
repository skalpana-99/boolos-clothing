#!/usr/bin/env node
/*
 * The local test ERPNext (infra/erpnext; plan in its README). Everything stays on this PC.
 *
 *   node scripts/erp-local.mjs up              start it (first run: site, ERPNext, our app, test data; 5-10 minutes)
 *   node scripts/erp-local.mjs use [harness]   point the website's ERP_* settings in .env at it (or back at the harness)
 *   node scripts/erp-local.mjs down [--wipe]   stop it (--wipe also deletes its data)
 *
 * Signing keys are the same ones the connector harness uses: private halves in .env (ERP_SIGNING_KEYS), public halves
 * in .connector-harness/keys.json. Only the public halves are passed to the ERP.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateKeySet } from '../packages/ports/src/connector/envelope.ts';

const root = join(import.meta.dirname, '..');
const envFile = join(root, '.env');
const pubFile = join(root, '.connector-harness', 'keys.json');
const compose = ['compose', '--env-file', envFile, '-f', join(root, 'infra/erpnext/compose.yaml')];
const ERP_PORT = 8090;
const HARNESS_PORT = 4380;

const envText = () => (existsSync(envFile) ? readFileSync(envFile, 'utf8') : '');
const envValue = (name) => envText().match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1]?.trim();
const docker = (args, extra = {}) => spawnSync('docker', [...compose, ...args], { stdio: 'inherit', ...extra }).status ?? 1;

function merchantAndChannel() {
  const cfg = JSON.parse(readFileSync(join(root, 'site.config.json'), 'utf8'));
  if (!cfg.erp?.merchant) throw new Error('site.config.json has no "erp" section (merchant, channel)');
  return cfg.erp;
}

/** The site's signing keys: made once, shared with the connector harness. */
function ensureKeys(merchant) {
  if (envValue('ERP_SIGNING_KEYS') && existsSync(pubFile)) return;
  const { privateKeys, publicKeys } = generateKeySet(merchant);
  mkdirSync(join(root, '.connector-harness'), { recursive: true });
  writeFileSync(pubFile, JSON.stringify(publicKeys, null, 2) + '\n');
  const kept = envText().split('\n').filter((l) => !/^ERP_SIGNING_KEYS=/.test(l)).join('\n').trimEnd();
  writeFileSync(envFile, kept + '\n', { mode: 0o600 });
  appendFileSync(envFile, `ERP_SIGNING_KEYS=${Buffer.from(JSON.stringify(privateKeys)).toString('base64')}\n`);
  console.log(`Made signing keys for "${merchant}" (private in .env, public in .connector-harness/keys.json).`);
}

/** Replace (or add) the website's ERP_* lines in .env. */
function setSiteErp(values) {
  const kept = envText().split('\n').filter((l) => !/^ERP_(BASE_URL|SITE|API_KEY|API_SECRET)=/.test(l) && !/^# Connector harness/.test(l));
  const lines = Object.entries(values).map(([k, v]) => `${k}=${v}`);
  writeFileSync(envFile, [...kept.join('\n').trimEnd().split('\n'), ...lines, ''].join('\n'), { mode: 0o600 });
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'up') {
  for (const name of ['ERP_DB_ROOT_PASSWORD', 'ERP_ADMIN_PASSWORD', 'ERP_CACHE_PASSWORD', 'ERP_LOCAL_API_KEY', 'ERP_LOCAL_API_SECRET']) {
    if (!envValue(name)) { console.error(`${name} is missing: run node scripts/make-env.mjs --add-missing`); process.exit(2); }
  }
  const { merchant, channel } = merchantAndChannel();
  ensureKeys(merchant);
  const env = {
    ...process.env,
    ERP_MERCHANT: merchant,
    ERP_CHANNEL: channel,
    ERP_PUBLIC_KEYS_B64: Buffer.from(readFileSync(pubFile, 'utf8')).toString('base64'),
  };
  process.exitCode = docker(['up', '-d', '--wait'], { env });
  if (!process.exitCode) console.log(`\nLocal ERPNext: http://erp.localhost:${ERP_PORT} (Administrator / ERP_ADMIN_PASSWORD in .env). Next: node scripts/erp-local.mjs use`);
  else console.log('\nSetup logs: docker compose -f infra/erpnext/compose.yaml logs setup');
} else if (cmd === 'use') {
  if (arg === 'harness') {
    setSiteErp({ ERP_BASE_URL: `http://127.0.0.1:${HARNESS_PORT}`, ERP_SITE: 'local-erp', ERP_API_KEY: 'harness', ERP_API_SECRET: 'harness' });
    console.log('The website\'s connector settings now point at the harness (node scripts/connector-harness.mjs).');
  } else {
    setSiteErp({ ERP_BASE_URL: `http://127.0.0.1:${ERP_PORT}`, ERP_SITE: 'erp.localhost', ERP_API_KEY: envValue('ERP_LOCAL_API_KEY'), ERP_API_SECRET: envValue('ERP_LOCAL_API_SECRET') });
    console.log('The website\'s connector settings now point at the local ERPNext. Restart the website with PORTS_ADAPTER=connector.');
  }
} else if (cmd === 'down') {
  process.exitCode = docker(['down', ...(arg === '--wipe' ? ['-v'] : [])]);
} else {
  console.error('usage: node scripts/erp-local.mjs up | use [harness] | down [--wipe]');
  process.exitCode = 2;
}
