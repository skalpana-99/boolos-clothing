import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unseal } from '../src/storefront/seal.ts';
import { mint } from './storefront-fake.ts';

/* scripts/queue-keys.mjs: keys go outside the repo, and the push key's secret is never printed. */

const SCRIPT = fileURLToPath(new URL('../../../scripts/queue-keys.mjs', import.meta.url));
const run = (...args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });

test('the key tool refuses a folder inside the repo', () => {
  const r = run('--merchant', 'dose', '--out', fileURLToPath(new URL('../tmp-keys', import.meta.url)));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /inside the repo/);
});

test('the key tool prints the seal public key and install step, never a secret; --handover seals the push key', () => {
  const dir = mkdtempSync(join(tmpdir(), 'queue-keys-'));
  try {
    const r = run('--merchant', 'dose', '--out', join(dir, 'plain'));
    assert.equal(r.status, 0, r.stderr);
    const push = JSON.parse(readFileSync(join(dir, 'plain', 'PUSH_HMAC_KEYS.json'), 'utf8'));
    const seal = Object.values(JSON.parse(readFileSync(join(dir, 'plain', 'ERP_SEAL_KEYS.json'), 'utf8')))[0] as any;
    assert.equal(push.merchant, 'dose');
    assert.equal(seal.scope, 'platform-seal');
    const printed = r.stdout + r.stderr;
    assert.ok(!printed.includes(push.keys[0].secret_b64u), 'the push secret is never printed');
    assert.ok(!printed.includes(seal.privateJwk.d), 'the seal private key is never printed');
    assert.ok(printed.includes(seal.publicJwk.x), 'the seal public key is printed');
    assert.match(printed, /bench --site <site> execute storefront_connector\.keys\.install --kwargs/);
    assert.match(printed, /secure channel/);

    const handover = mint();
    const pubFile = join(dir, 'handover.pub.json');
    writeFileSync(pubFile, JSON.stringify({ ...handover.publicJwk, kid: 'surge-handover.t1' }));
    const h = run('--merchant', 'dose', '--out', join(dir, 'sealed'), '--handover', pubFile);
    assert.equal(h.status, 0, h.stderr);
    const pushed = JSON.parse(readFileSync(join(dir, 'sealed', 'PUSH_HMAC_KEYS.json'), 'utf8')).keys[0];
    assert.ok(!(h.stdout + h.stderr).includes(pushed.secret_b64u));
    const opened = JSON.parse(unseal(readFileSync(join(dir, 'sealed', 'push-key.sealed.txt'), 'utf8').trim(), handover.privateJwk).toString('utf8'));
    assert.deepEqual(opened, { merchant: 'dose', key: pushed }, 'only the handover key opens it, and it holds the same push key');

    assert.equal(run('--merchant', 'dose', '--out', join(dir, 'plain')).status, 1, 'existing keys are never overwritten');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
