/*
 * THE PUSH QUEUE INTAKE: the sync worker takes the ERP's changes from an AWS SQS FIFO queue as they happen, instead of
 * only every pull interval. Off by default (site.config.json `erp.push.enabled`); the pull (feed_changes) stays on
 * as the default and the fallback, and its timer keeps running when push is on. Read only in COMMERCE_ROLE=sync.
 *
 * A message is the connector's `storefront-batch/1` (as Dose's queue-contract.ts): the body is a sealed token
 * (seal.ts) of {"batch_id", "events": [<ES256 JWS>, ...]}, and its attributes carry the push HMAC (push-hmac.ts).
 * The checks, in Dose's order, each one before anything later is touched:
 *   1. schema, tenant and the HMAC over the body as it arrived (before any decrypt);
 *   2. the seal: an unsealed body is refused while PUSH_QUEUE_REQUIRE_SEALED is on (the default); a sealed one is
 *      opened with the seal private key its own `kid` names (ERP_SEAL_KEYS or an ERP_SEAL_KEYS_G<n> slot);
 *   3. each event's ES256 signature with the site's connector public key (ERP_STOREFRONT_KEYS), its tenant and site;
 *   4. applied to the same FeedStore the pull writes, under the store's lock (backend.ts applyPushed: duplicates are
 *      no-ops, a gap runs the pull first).
 * The SQS message is deleted only after the store has committed. A refused message is left (SQS offers it again and,
 * after the queue's receive limit, moves it to the dead-letter queue) and logged by id and reason: never a body, a key
 * or a shopper's data.
 */
import { createVerify, createPublicKey, type JsonWebKey } from 'node:crypto';
import { PREVIOUS_KEY_GRACE_SECONDS, b64uDecode, signingInput, type KeyService } from './envelope.ts';
import { unpackBody } from './packing.ts';
import { QUEUE_SCHEMA_ALERTS, verifyQueueMessage, type PushKey } from './push-hmac.ts';
import { looksSealed, sealedHeader, unseal, UnsealError } from './seal.ts';
import type { AwsCredentials, QueueMessage, SqsClient } from './sqs.ts';
import type { FeedStore, Wire } from './feed-store.ts';

export const SEAL_SCOPE = 'platform-seal';
export const EVENT_CAP_BYTES = 60 * 1024;

// ------------------------------------------------------------------ settings (the sync worker's env only)

export interface PushQueueSettings {
  queueUrl: string;
  region: string;
  credentials: AwsCredentials;
  requireSealed: boolean;
  hmacKeys: PushKey[];
  sealKeys: Record<string, JsonWebKey>;
}

/** `NAME` then every `NAME_G<n>` slot (oldest generation first), as Dose: a rotation keeps the old key in a slot. */
function slots(env: Record<string, string | undefined>, name: string): [string, string][] {
  const re = new RegExp(`^${name}_G([1-9][0-9]{0,5})$`);
  const found = Object.keys(env).map((k) => [k, re.exec(k)] as const).filter(([k, m]) => m && env[k]?.trim()).sort((a, b) => Number(a[1]![1]) - Number(b[1]![1]));
  return [...(env[name]?.trim() ? [[name, env[name]!]] : []), ...found.map(([k]) => [k, env[k]!])] as [string, string][];
}

function json(name: string, raw: string): any { // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    return JSON.parse(raw.replace(/^﻿/, ''));
  } catch (err) {
    // Never err.message: it quotes the text, and the text is a secret.
    throw new Error(`${name} is not valid JSON (${(err as Error).name})`);
  }
}

/** Reads PUSH_QUEUE_*, PUSH_HMAC_KEYS(_G<n>) and ERP_SEAL_KEYS(_G<n>). Errors name a variable, never quote it. */
export function pushQueueSettings(env: Record<string, string | undefined>, merchant: string): PushQueueSettings {
  const need = (n: string) => {
    const v = env[n]?.trim();
    if (!v) throw new Error(`erp.push is on but ${n} is not set (see .env.example)`);
    return v;
  };
  const hmacKeys: PushKey[] = [];
  for (const [name, raw] of slots(env, 'PUSH_HMAC_KEYS')) {
    const f = json(name, raw);
    if (!f || f.merchant !== merchant || !Array.isArray(f.keys)) throw new Error(`${name} must be {"merchant": "${merchant}", "keys": [...]}`);
    for (const k of f.keys) {
      if (!k || typeof k.id !== 'string' || typeof k.secret_b64u !== 'string') throw new Error(`${name} holds a key with no id or no secret`);
      hmacKeys.push({ id: k.id, secret_b64u: k.secret_b64u, created_at: String(k.created_at ?? ''), retired_at: k.retired_at ?? null });
    }
  }
  if (!hmacKeys.length) throw new Error('erp.push is on but PUSH_HMAC_KEYS is not set (see .env.example)');
  const sealKeys: Record<string, JsonWebKey> = {};
  for (const [name, raw] of slots(env, 'ERP_SEAL_KEYS')) {
    const blob = json(name, raw);
    if (!blob || typeof blob !== 'object' || Array.isArray(blob)) throw new Error(`${name} must be one JSON object keyed by kid`);
    for (const [kid, e] of Object.entries(blob as Record<string, any>)) { // eslint-disable-line @typescript-eslint/no-explicit-any
      if (e?.merchant !== merchant || e?.scope !== SEAL_SCOPE || typeof e?.privateJwk?.d !== 'string') continue;
      if (kid in sealKeys) throw new Error(`${name} repeats seal key ${kid}: a kid may be in one place only`);
      sealKeys[kid] = e.privateJwk;
    }
  }
  if (!Object.keys(sealKeys).length) throw new Error(`erp.push is on but ERP_SEAL_KEYS holds no ${SEAL_SCOPE} private key for ${merchant}`);
  return {
    queueUrl: need('PUSH_QUEUE_URL'),
    region: need('PUSH_QUEUE_REGION'),
    credentials: { accessKeyId: need('PUSH_QUEUE_ACCESS_KEY_ID'), secretAccessKey: need('PUSH_QUEUE_SECRET_ACCESS_KEY'), ...(env.PUSH_QUEUE_SESSION_TOKEN?.trim() ? { sessionToken: env.PUSH_QUEUE_SESSION_TOKEN.trim() } : {}) },
    requireSealed: env.PUSH_QUEUE_REQUIRE_SEALED?.trim() !== '0',
    hmacKeys,
    sealKeys,
  };
}

// ------------------------------------------------------------------ one event (Dose envelope/event.ts, the checks we need)

class EventRefused extends Error {}

/** Verify one pushed event (typ surge/event, ES256, a connector key of this merchant) and return its claims, body unpacked. */
export async function verifyEvent(envelope: string, o: { keys: KeyService; merchant: string; site: string; now?: number }): Promise<Wire> {
  if (typeof envelope !== 'string' || Buffer.byteLength(envelope) > EVENT_CAP_BYTES) throw new EventRefused('over_cap');
  const parts = envelope.split('.');
  if (parts.length !== 3) throw new EventRefused('malformed');
  let header: Wire;
  let claims: Wire;
  try {
    header = JSON.parse(b64uDecode(parts[0]).toString('utf8'));
  } catch {
    throw new EventRefused('malformed');
  }
  // typ first: a signed REPLY must never pass as an event.
  if (header?.typ !== 'surge/event') throw new EventRefused('bad_typ');
  if (header.alg !== 'ES256' || header.v !== 1 || typeof header.kid !== 'string') throw new EventRefused('malformed');
  const nowSec = Math.floor((o.now ?? Date.now()) / 1000);
  const keys = (await o.keys.verifyingKeys(header.kid)).filter((k) => k.merchant === o.merchant && k.scope === 'connector' && !(k.retiredAt != null && nowSec - k.retiredAt > PREVIOUS_KEY_GRACE_SECONDS));
  if (!keys.length) throw new EventRefused('unknown_kid');
  let sig: Buffer;
  try {
    sig = b64uDecode(parts[2]);
  } catch {
    throw new EventRefused('malformed');
  }
  const ok = keys.some((k) => {
    try {
      return createVerify('SHA256').update(signingInput(parts[0], parts[1])).verify({ key: createPublicKey({ key: k.publicJwk as never, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, sig);
    } catch {
      return false;
    }
  });
  if (!ok) throw new EventRefused('bad_signature');
  try {
    claims = JSON.parse(b64uDecode(parts[1]).toString('utf8'));
  } catch {
    throw new EventRefused('malformed');
  }
  if (claims?.iss !== 'connector' || claims.aud !== 'surge-platform' || claims.schema !== 'storefront-event/1') throw new EventRefused('wrong_claims');
  if (claims.tenant !== o.merchant) throw new EventRefused('wrong_tenant');
  if (claims.site !== o.site) throw new EventRefused('wrong_site');
  if (!Number.isSafeInteger(claims.seq) || claims.seq <= 0 || typeof claims.kind !== 'string') throw new EventRefused('malformed');
  try {
    return { ...claims, body: unpackBody(claims.body) };
  } catch {
    throw new EventRefused('malformed');
  }
}

// ------------------------------------------------------------------ the receive loop

export interface PushQueueOptions {
  client: SqsClient;
  store: FeedStore;
  /** backend.ts applyPushed. */
  apply: (events: Wire[], signal?: AbortSignal) => Promise<{ applied: number; pulled: boolean }>;
  /** The site's key service: the connector's PUBLIC key verifies each event. */
  keys: KeyService;
  merchant: string;
  site: string;
  hmacKeys: PushKey[];
  /** Seal private keys by kid. */
  sealKeys: Readonly<Record<string, JsonWebKey>>;
  requireSealed: boolean;
  log?: (line: Record<string, unknown>) => void;
  now?: () => number;
  /** How long to wait for the pull to let go of the lock before leaving a message for later. */
  lockWaitMs?: number;
}

export type Outcome = 'applied' | 'duplicate' | 'alert' | 'busy' | 'failed' | `refused:${string}`;

export interface PushQueue {
  /** One receive and one pass over what came. Never throws on a message; throws only if SQS itself fails. */
  pollOnce(signal?: AbortSignal): Promise<{ received: number; deleted: number; outcomes: Outcome[] }>;
  start(): void;
  stop(): void;
}

export function createPushQueue(o: PushQueueOptions): PushQueue {
  const now = o.now ?? Date.now;
  const log = o.log ?? (() => {});
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  /** Steps 1 to 3: the events to apply, or why the message is refused. */
  async function check(m: QueueMessage): Promise<{ events: Wire[] } | { alert: true } | { refused: string }> {
    const v = verifyQueueMessage({ keys: o.hmacKeys, merchant: o.merchant, body: m.body, attributes: m.attributes, now: now() });
    if (!v.ok) return { refused: v.reason };
    // Alerts (events the connector gave up on) carry nothing to apply: the pull reads the feed itself.
    if (v.schema === QUEUE_SCHEMA_ALERTS) return { alert: true };
    let raw: string;
    if (!looksSealed(m.body)) {
      if (o.requireSealed) return { refused: 'unsealed' };
      raw = m.body;
    } else {
      const header = sealedHeader(m.body);
      const key = typeof header.kid === 'string' ? o.sealKeys[header.kid] : undefined;
      if (!key) return { refused: 'unknown_seal_kid' };
      try {
        raw = unseal(m.body, key).toString('utf8');
      } catch (err) {
        return { refused: `bad_seal:${err instanceof UnsealError ? err.reason : 'did_not_open'}` };
      }
      if (typeof header.tenant === 'string' && header.tenant !== o.merchant) return { refused: 'bad_seal:wrong_tenant' };
    }
    let batch: Wire;
    try {
      batch = JSON.parse(raw);
    } catch {
      return { refused: 'malformed' };
    }
    if (!Array.isArray(batch?.events) || !batch.events.length) return { refused: 'malformed' };
    const events: Wire[] = [];
    for (const e of batch.events) {
      try {
        events.push(await verifyEvent(e, { keys: o.keys, merchant: o.merchant, site: o.site, now: now() }));
      } catch (err) {
        return { refused: `bad_event:${err instanceof EventRefused ? err.message : 'malformed'}` };
      }
    }
    return { events };
  }

  /** Step 4, under the store's lock: the pull and the push never run together. */
  async function apply(events: Wire[]): Promise<Outcome> {
    const deadline = now() + (o.lockWaitMs ?? 10_000);
    for (;;) {
      const got = await o.store.tryLock(() => o.apply(events, AbortSignal.timeout(2 * 60_000)));
      if (got.ran) return got.value.applied || got.value.pulled ? 'applied' : 'duplicate';
      if (now() >= deadline) return 'busy';
      await sleep(250);
    }
  }

  async function pollOnce(signal?: AbortSignal) {
    const messages = await o.client.receive(signal);
    const outcomes: Outcome[] = [];
    let deleted = 0;
    for (const m of messages) {
      let outcome: Outcome;
      try {
        const c = await check(m);
        outcome = 'refused' in c ? `refused:${c.refused}` : 'alert' in c ? 'alert' : await apply(c.events);
      } catch (err) {
        // The store or the pull failed: left on the queue, offered again after its visibility timeout.
        outcome = 'failed';
        log({ at: new Date(now()).toISOString(), event: 'erp_push_failed', message_id: m.id, error: (err instanceof Error ? err.message : String(err)).slice(0, 300) });
      }
      outcomes.push(outcome);
      if (outcome === 'applied' || outcome === 'duplicate' || outcome === 'alert') {
        await o.client.delete(m.receipt);
        deleted += 1;
      } else if (outcome !== 'failed') {
        log({ at: new Date(now()).toISOString(), event: outcome === 'busy' ? 'erp_push_busy' : 'erp_push_refused', message_id: m.id, reason: outcome });
      }
    }
    return { received: messages.length, deleted, outcomes };
  }

  let stopped = true;
  let ctrl: AbortController | null = null;
  async function loop() {
    let failures = 0;
    while (!stopped) {
      ctrl = new AbortController();
      try {
        await pollOnce(ctrl.signal);
        failures = 0;
      } catch (err) {
        if (stopped) break;
        failures += 1;
        log({ at: new Date(now()).toISOString(), event: 'erp_push_queue_failed', failures, error: (err instanceof Error ? err.message : String(err)).slice(0, 300) });
        await sleep(Math.min(1000 * 2 ** failures, 5 * 60_000));
      }
    }
  }
  return {
    pollOnce,
    start() {
      if (!stopped) return;
      stopped = false;
      void loop();
    },
    stop() {
      stopped = true;
      ctrl?.abort();
    },
  };
}
