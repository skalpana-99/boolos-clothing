#!/usr/bin/env node
/*
 * Run the site against the CONNECTOR adapter on this PC, without a real ERPNext:
 *   1. makes local signing keys once: private halves go in .env (git-ignored) as ERP_SIGNING_KEYS (base64 JSON),
 *      public halves in .connector-harness/keys.json (what the ERP team would install on a real ERP);
 *   2. starts the connector harness (connector/harness/serve.py: the real connector checks + a stand-in ERP).
 * Then start the website with PORTS_ADAPTER=connector (see packages/ports/README.md). Test use only.
 *
 *   node scripts/connector-harness.mjs [--port 4380]
 */
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateKeySet } from '../packages/ports/src/connector/envelope.ts';

const args = process.argv.slice(2);
const port = args.includes('--port') ? Number(args[args.indexOf('--port') + 1]) : 4380;
const cfg = JSON.parse(readFileSync('site.config.json', 'utf8'));
const merchant = cfg.erp?.merchant;
if (!merchant) {
  console.error('site.config.json has no "erp" section (merchant, channel). Add one first.');
  process.exit(1);
}
const dir = '.connector-harness';
const pubFile = join(dir, 'keys.json');
const envText = existsSync('.env') ? readFileSync('.env', 'utf8') : '';
if (!/^ERP_SIGNING_KEYS=/m.test(envText) || !existsSync(pubFile)) {
  const { privateKeys, publicKeys } = generateKeySet(merchant);
  mkdirSync(dir, { recursive: true });
  writeFileSync(pubFile, JSON.stringify(publicKeys, null, 2) + '\n');
  const kept = envText.split('\n').filter((l) => !/^ERP_(BASE_URL|SITE|API_KEY|API_SECRET|SIGNING_KEYS)=/.test(l)).join('\n').trimEnd();
  writeFileSync('.env', kept + '\n', { mode: 0o600 });
  appendFileSync('.env', [
    '# Connector harness (local test only), made by scripts/connector-harness.mjs',
    `ERP_BASE_URL=http://127.0.0.1:${port}`,
    'ERP_SITE=local-erp',
    'ERP_API_KEY=harness',
    'ERP_API_SECRET=harness',
    `ERP_SIGNING_KEYS=${Buffer.from(JSON.stringify(privateKeys)).toString('base64')}`,
    '',
  ].join('\n'));
  console.log(`Made local signing keys for "${merchant}" (private in .env, public in ${pubFile}).`);
}
const python = process.platform === 'win32' ? 'python' : 'python3';
const child = spawn(python, ['-I', 'connector/harness/serve.py', '--port', String(port), '--keys', pubFile, '--site', 'local-erp', '--merchant', merchant], { stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 0));
