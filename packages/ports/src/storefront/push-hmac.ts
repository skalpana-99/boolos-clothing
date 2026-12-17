/*
 * The OUTER check on a queue message: a HMAC-SHA256 with the push key, a secret shared with the ERP site. Taken from
 * Dose's push-hmac.ts and queue-contract.ts (Dose 1a6600ce), receiving half only; the ERP side is the connector's
 * push_hmac.py. The string signed is, \n-joined with no trailing newline:
 *
 *     v1
 *     <X-Surge-Timestamp>                      unix seconds
 *     <merchant>
 *     QUEUE
 *     /queue/v1/<merchant>/<schema>
 *     <lowercase hex sha256 of the message body EXACTLY AS IT ARRIVED (the sealed text)>
 *
 * so it is checked before anything is opened, and the schema cannot be relabelled. The timestamp window is 15 days
 * (SQS keeps a message 14 days, plus one): a queue holds messages on purpose. A future timestamp is refused too.
 * Nothing here logs or returns a secret.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const QUEUE_SCHEMA_BATCH = 'storefront-batch/1';
export const QUEUE_SCHEMA_ALERTS = 'storefront-alerts/1';
export const QUEUE_HMAC_WINDOW_S = 15 * 24 * 60 * 60;

export interface PushKey {
  id: string;
  /** base64url of the raw key bytes. Never logged. */
  secret_b64u: string;
  created_at: string;
  retired_at: string | null;
}

export type QueueRefusal = 'no_schema' | 'unknown_schema' | 'unsigned' | 'wrong_tenant' | 'unknown_key' | 'stale' | 'bad_hmac';

export const queueSigningString = (a: { timestamp: string; merchant: string; schema: string; bodySha256: string }) =>
  ['v1', a.timestamp, a.merchant, 'QUEUE', `/queue/v1/${a.merchant}/${a.schema}`, a.bodySha256].join('\n');

const hmacHex = (secretB64u: string, message: string) => createHmac('sha256', Buffer.from(secretB64u, 'base64url')).update(message, 'utf8').digest('hex');
const sha256Hex = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

/** Live: created, and not yet retired. */
export function isLive(k: PushKey, nowMs: number): boolean {
  const created = Date.parse(k.created_at);
  if (Number.isFinite(created) && created > nowMs) return false;
  if (k.retired_at == null) return true;
  const retired = Date.parse(k.retired_at);
  return Number.isFinite(retired) && nowMs < retired;
}

/** One attribute, whatever its case (SQS keeps names as sent). */
export function attr(attributes: Record<string, string>, name: string): string | null {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(attributes)) if (k.toLowerCase() === lower) return v;
  return null;
}

/** The attributes a sender puts on a message (the ERP side does this; here for the tests). */
export function signQueueMessage(a: { key: PushKey; merchant: string; schema: string; body: string; now?: number }): Record<string, string> {
  const timestamp = String(Math.floor((a.now ?? Date.now()) / 1000));
  const sig = hmacHex(a.key.secret_b64u, queueSigningString({ timestamp, merchant: a.merchant, schema: a.schema, bodySha256: sha256Hex(a.body) }));
  return { schema: a.schema, 'X-Surge-Merchant': a.merchant, 'X-Surge-Key-Id': a.key.id, 'X-Surge-Timestamp': timestamp, 'X-Surge-Signature': `v1=${sig}` };
}

/** Schema, then tenant, then the HMAC (key by id, timestamp window, constant-time compare). */
export function verifyQueueMessage(a: { keys: PushKey[]; merchant: string; body: string; attributes: Record<string, string>; now?: number }):
  { ok: true; schema: string; keyId: string } | { ok: false; reason: QueueRefusal } {
  const now = a.now ?? Date.now();
  const schema = attr(a.attributes, 'schema');
  if (!schema) return { ok: false, reason: 'no_schema' };
  if (schema !== QUEUE_SCHEMA_BATCH && schema !== QUEUE_SCHEMA_ALERTS) return { ok: false, reason: 'unknown_schema' };
  const tenant = attr(a.attributes, 'x-surge-merchant');
  if (tenant !== null && tenant !== a.merchant) return { ok: false, reason: 'wrong_tenant' };
  const keyId = attr(a.attributes, 'x-surge-key-id');
  const ts = attr(a.attributes, 'x-surge-timestamp');
  const sig = attr(a.attributes, 'x-surge-signature');
  if (!tenant || !keyId || !ts || !sig || !/^\d{1,15}$/.test(ts) || !/^v1=[0-9a-f]{64}$/.test(sig)) return { ok: false, reason: 'unsigned' };
  const key = a.keys.find((k) => k.id === keyId && isLive(k, now));
  if (!key) return { ok: false, reason: 'unknown_key' };
  if (Math.abs(Math.floor(now / 1000) - Number(ts)) > QUEUE_HMAC_WINDOW_S) return { ok: false, reason: 'stale' };
  const expected = Buffer.from(hmacHex(key.secret_b64u, queueSigningString({ timestamp: ts, merchant: a.merchant, schema, bodySha256: sha256Hex(a.body) })), 'utf8');
  const given = Buffer.from(sig.slice(3), 'utf8');
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, reason: 'bad_hmac' };
  return { ok: true, schema, keyId: key.id };
}
