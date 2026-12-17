#!/usr/bin/env node
/*
 * The push queue's two keys (packages/ports README, "Push queue"), made into files in a folder OUTSIDE this repo.
 *
 *   node scripts/queue-keys.mjs --merchant <id> --out <folder outside the repo> [--handover <surge-handover public JWK file>]
 *
 * It makes:
 *   - the SEAL key pair (P-256, scope platform-seal): the ERP site seals every queue batch to its public half, and only
 *     the sync worker, holding the private half, can open one. Written to <out>/ERP_SEAL_KEYS.json (the worker's
 *     ERP_SEAL_KEYS value). Its PUBLIC half is printed with the ERP team's install command.
 *   - the PUSH key (32 random bytes, HMAC-SHA256): a secret shared with the ERP site, which signs each message with it.
 *     Written to <out>/PUSH_HMAC_KEYS.json (the worker's PUSH_HMAC_KEYS value). NEVER printed. With --handover it is
 *     also sealed to Surge's handover key (as Dose: `handover-key.mjs open` reads it) into <out>/push-key.sealed.txt;
 *     without, the ERP site's entry is written to <out>/storefront_push_hmac_key.json, to go to the ERP team by a
 *     secure channel (never email or chat in the clear).
 * Files are mode 0600 where the OS allows. Existing files are never overwritten.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { seal } from '../packages/ports/src/storefront/seal.ts';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function arg(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

/** True when `path` is the repo or inside it (case-blind on Windows, symlinks resolved where they exist). */
export function insideRepo(path) {
  const real = (p) => { try { return realpathSync(p); } catch { return resolve(p); } };
  let target = resolve(path);
  // The folder may not exist yet: resolve its nearest existing parent.
  let probe = target;
  while (!existsSync(probe) && dirname(probe) !== probe) probe = dirname(probe);
  target = join(real(probe), relative(probe, target));
  const rel = relative(process.platform === 'win32' ? real(REPO).toLowerCase() : real(REPO), process.platform === 'win32' ? target.toLowerCase() : target);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function writeSecret(file, text) {
  if (existsSync(file)) throw new Error(`${file} exists already; move it away first (keys are never overwritten)`);
  writeFileSync(file, text, { mode: 0o600 });
  try { chmodSync(file, 0o600); } catch { /* Windows: the folder's own permissions apply */ }
}

function main(args) {
  const merchant = arg(args, '--merchant');
  const out = arg(args, '--out');
  const handover = arg(args, '--handover');
  if (!merchant || !/^[a-z0-9-]+$/.test(merchant) || !out) {
    process.stderr.write('usage: node scripts/queue-keys.mjs --merchant <id> --out <folder outside the repo> [--handover <public JWK file>]\n');
    return 2;
  }
  if (insideRepo(out)) throw new Error(`${out} is inside the repo: keys must never be where git can see them. Pick a folder outside it.`);
  let handoverJwk = null;
  if (handover) {
    try {
      handoverJwk = JSON.parse(readFileSync(handover, 'utf8').replace(/^﻿/, ''));
    } catch (err) {
      throw new Error(`${handover} is not a JSON file (${err.name})`);
    }
    if (handoverJwk?.kty !== 'EC' || handoverJwk.crv !== 'P-256' || typeof handoverJwk.kid !== 'string' || 'd' in handoverJwk) {
      throw new Error(`${handover} is not Surge's handover PUBLIC key (an EC P-256 JWK with a kid and no private part)`);
    }
  }
  mkdirSync(out, { recursive: true });

  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pub = pair.publicKey.export({ format: 'jwk' });
  const priv = pair.privateKey.export({ format: 'jwk' });
  const kid = `${merchant}.platform-seal.${day}.${randomBytes(3).toString('hex')}`;
  const publicJwk = { kty: 'EC', crv: 'P-256', x: pub.x, y: pub.y };
  const sealBlob = { [kid]: { merchant, scope: 'platform-seal', alg: 'ECDH-ES', publicJwk, privateJwk: { ...publicJwk, d: priv.d } } };
  const entry = { id: `${merchant}-push-${day}a`, secret_b64u: randomBytes(32).toString('base64url'), created_at: new Date().toISOString(), retired_at: null };

  writeSecret(join(out, 'ERP_SEAL_KEYS.json'), `${JSON.stringify(sealBlob)}\n`);
  writeSecret(join(out, 'PUSH_HMAC_KEYS.json'), `${JSON.stringify({ merchant, keys: [entry] })}\n`);
  let pushNote;
  if (handoverJwk) {
    const token = seal(JSON.stringify({ merchant, key: entry }), handoverJwk, { typ: 'clonemalone/push-key', kid: handoverJwk.kid, merchant });
    writeSecret(join(out, 'push-key.sealed.txt'), `${token}\n`);
    pushNote = `The push key ${entry.id} is sealed to Surge's handover key ${handoverJwk.kid} in ${join(out, 'push-key.sealed.txt')}.\nSend that file to Surge; only the handover key's holder can open it, and sets it as the site's storefront_push_hmac_key.`;
  } else {
    writeSecret(join(out, 'storefront_push_hmac_key.json'), `${JSON.stringify(entry)}\n`);
    pushNote = `The push key ${entry.id} is in ${join(out, 'storefront_push_hmac_key.json')} (the ERP site's entry). It is a shared SECRET:\ngive it to the ERP team by a secure channel only (a password manager share, never email or chat), then delete that file.\nThey set it with: bench --site <site> set-config storefront_push_hmac_key "$(cat <that file>)"`;
  }

  const install = { blob: { [kid]: { merchant, scope: 'platform-seal', publicJwk } } };
  process.stdout.write([
    `Seal key ${kid}, PUBLIC half (safe to share):`,
    JSON.stringify(publicJwk),
    '',
    'The ERP team installs it on the shop\'s site with:',
    `  bench --site <site> execute storefront_connector.keys.install --kwargs '${JSON.stringify(install)}'`,
    '',
    pushNote,
    '',
    `For the sync worker (Railway variables, sync service only): ERP_SEAL_KEYS = ${join(out, 'ERP_SEAL_KEYS.json')}, PUSH_HMAC_KEYS = ${join(out, 'PUSH_HMAC_KEYS.json')}.`,
    '',
  ].join('\n'));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (err) {
    process.stderr.write(`queue-keys: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
}
