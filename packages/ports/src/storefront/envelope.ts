/*
 * The signed envelope of the ERP team's storefront_connector (connector-repo), TypeScript side. Taken from Dose's
 * platform/packages/envelope/src/index.ts (whataboutseo/Dose origin/main 68f518ab) with one change: EnvelopeError
 * declares its field (Node's type stripping runs no parameter properties). The Python side is the connector's
 * envelope.py; test/storefront-envelope.test.ts checks this file against the connector's own vectors.
 */
/**
 * @dose/envelope - the signed request/response envelope.
 *
 * JWS compact serialisation, ES256, raw r||s signatures. See README.md for the wire
 * format and the verification order. The payload travels base64url-encoded and is
 * verified over the bytes that arrived, so a Python implementation and this one cannot
 * drift on JSON canonicalisation.
 *
 * Nothing here knows about HTTP. The callers do.
 */
import { createHash, createPrivateKey, createPublicKey, createSign, createVerify, randomUUID, timingSafeEqual } from 'node:crypto';
import type { JsonWebKey } from 'node:crypto';

export const ENVELOPE_VERSION = 1 as const;
export const ENVELOPE_TYP = 'surge/env' as const;
export const ENVELOPE_ALG = 'ES256' as const;

/**
 * 64 KB (DECISIONS O5a). Raised from 8,192, which was CloudFront's SizeRestrictions_BODY
 * managed rule on an edge Surge did not control; the plan's own text calls a 12-can
 * quote_cart borderline against it. Kept platform-side as defence in depth.
 */
export const BODY_CAP_BYTES = 64 * 1024;

/** Default envelope life. Short, because a nonce cache holds every live nonce. */
export const DEFAULT_TTL_SECONDS = 120;

/**
 * How long a verifier keeps accepting a retired platform key. A paid order is placed
 * whenever the relay gets through, even a day later (#flows), so this is 25 hours.
 */
export const PREVIOUS_KEY_GRACE_SECONDS = 25 * 60 * 60;

export type Audience = 'connector' | 'surge-platform';

export interface EnvelopeHeader {
  alg: typeof ENVELOPE_ALG;
  typ: typeof ENVELOPE_TYP;
  v: typeof ENVELOPE_VERSION;
  kid: string;
}

export interface RequestPayload<B = unknown> {
  iss: 'surge-platform';
  aud: 'connector';
  site: string;
  merchant: string;
  method: string;
  nonce: string;
  iat: number;
  exp: number;
  body: B;
}

export interface ResponsePayload<B = unknown> {
  iss: 'connector';
  aud: 'surge-platform';
  site: string;
  merchant: string;
  /** A hint only. Restores are detected by the change-log tail fingerprint (S4). */
  site_epoch: string;
  connector_build: string;
  nonce: string;
  iat: number;
  exp: number;
  ok: boolean;
  body: B;
}

export type EnvelopePayload<B = unknown> = RequestPayload<B> | ResponsePayload<B>;

/** Every way verification can fail, as a stable code the error taxonomy can key on. */
export type VerifyFailure =
  /**
   * No envelope was presented at all. Only the RECEIVING side can observe this - the
   * platform always has an envelope in hand - and it is the case a consumer meets most
   * often during a rollout, from a caller that has not been updated yet. The connector
   * returns it with HTTP 401 (requests.md #3a).
   */
  | 'unsigned'
  | 'malformed'
  | 'bad_header'
  | 'unknown_kid'
  | 'wrong_merchant'
  | 'bad_signature'
  | 'wrong_audience'
  | 'wrong_site'
  | 'expired'
  | 'issued_in_future'
  | 'replayed_nonce'
  | 'wrong_method'
  | 'over_cap'
  /**
   * D7 (19 Sep): a GENUINE envelope whose kid's scope is not the scope of the method it signed - a
   * `platform-read` key on `place_order`. Raised by the connector's guard after verification (HTTP 403).
   */
  | 'scope_mismatch';

export class EnvelopeError extends Error {
  readonly reason: VerifyFailure;
  constructor(reason: VerifyFailure, message?: string) {
    super(message ?? reason);
    this.reason = reason;
    this.name = 'EnvelopeError';
  }
}

// ------------------------------------------------------------------ key material

/**
 * Which job a key does. `platform` is the legacy unscoped request key; `platform-<scope>` (D7, 19 Sep) is a
 * request key that may only sign methods of that credential scope (`platform-read`, `platform-quote`,
 * `platform-orders`); `connector` is the site's reply key.
 */
export type KeyScope = 'platform' | 'connector' | `platform-${string}`;

export interface SigningKey {
  kid: string;
  merchant: string;
  scope: KeyScope;
  /** JWK private half. */
  privateJwk: JsonWebKey;
}

export interface VerifyingKey {
  kid: string;
  merchant: string;
  scope: KeyScope;
  publicJwk: JsonWebKey;
  /** Set when this key has been rotated out but is still inside its grace window. */
  retiredAt?: number;
}

/**
 * The only thing that has to change when a real KMS replaces the local file store.
 * Callers never touch key files.
 */
export interface KeyService {
  /** The key this side signs with, for a merchant and scope. */
  signingKey(merchant: string, scope: KeyScope): Promise<SigningKey>;
  /**
   * Every key that may verify a given kid. More than one because a retired platform key
   * stays acceptable for PREVIOUS_KEY_GRACE_SECONDS.
   */
  verifyingKeys(kid: string): Promise<VerifyingKey[]>;
}

/** Replay protection. Backed by Valkey in the services; a Map in tests. */
export interface NonceStore {
  /** True when this nonce is new and has now been recorded. False when it was a replay. */
  claim(nonce: string, ttlSeconds: number): Promise<boolean>;
}

export class MemoryNonceStore implements NonceStore {
  private readonly seen = new Map<string, number>();
  async claim(nonce: string, ttlSeconds: number): Promise<boolean> {
    const now = Date.now();
    for (const [k, expiry] of this.seen) if (expiry <= now) this.seen.delete(k);
    if (this.seen.has(nonce)) return false;
    this.seen.set(nonce, now + ttlSeconds * 1000);
    return true;
  }
}

// -------------------------------------------------------------------- base64url

export function b64uEncode(bytes: Uint8Array | Buffer): string {
  return Buffer.from(bytes).toString('base64url');
}

export function b64uDecode(s: string): Buffer {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new EnvelopeError('malformed', 'not base64url');
  return Buffer.from(s, 'base64url');
}

// -------------------------------------------------------------------- signing

function jwkToPrivate(jwk: JsonWebKey) {
  return createPrivateKey({ key: jwk as never, format: 'jwk' });
}

function jwkToPublic(jwk: JsonWebKey) {
  return createPublicKey({ key: jwk as never, format: 'jwk' });
}

/**
 * The exact bytes both implementations sign. ASCII by construction, which is the point:
 * there is no canonicalisation step to disagree about.
 */
export function signingInput(headerB64: string, payloadB64: string): Buffer {
  return Buffer.from(`${headerB64}.${payloadB64}`, 'ascii');
}

function encodeHeader(kid: string): string {
  // Key order is fixed so the vectors can assert the exact bytes.
  return b64uEncode(Buffer.from(JSON.stringify({ alg: ENVELOPE_ALG, typ: ENVELOPE_TYP, v: ENVELOPE_VERSION, kid }), 'utf8'));
}

function encodePayload(payload: object): string {
  return b64uEncode(Buffer.from(JSON.stringify(payload), 'utf8'));
}

/** Sign an already-built payload. Returns the compact envelope. */
export async function sign(payload: EnvelopePayload, key: SigningKey): Promise<string> {
  const headerB64 = encodeHeader(key.kid);
  const payloadB64 = encodePayload(payload);
  const signer = createSign('SHA256');
  signer.update(signingInput(headerB64, payloadB64));
  signer.end();
  // ieee-p1363 gives the raw 64-byte r||s the wire format wants; Python's `cryptography`
  // produces DER and has to convert. The vectors cover exactly that conversion.
  const sig = signer.sign({ key: jwkToPrivate(key.privateJwk), dsaEncoding: 'ieee-p1363' });
  const envelope = `${headerB64}.${payloadB64}.${b64uEncode(sig)}`;
  assertUnderCap(envelope);
  return envelope;
}

export interface BuildRequestOptions {
  site: string;
  merchant: string;
  method: string;
  body: unknown;
  ttlSeconds?: number;
  now?: number;
  nonce?: string;
}

export async function signRequest(opts: BuildRequestOptions, key: SigningKey): Promise<{ envelope: string; payload: RequestPayload }> {
  const iat = Math.floor((opts.now ?? Date.now()) / 1000);
  const payload: RequestPayload = {
    iss: 'surge-platform',
    aud: 'connector',
    site: opts.site,
    merchant: opts.merchant,
    method: opts.method,
    nonce: opts.nonce ?? randomUUID(),
    iat,
    exp: iat + (opts.ttlSeconds ?? DEFAULT_TTL_SECONDS),
    body: opts.body,
  };
  return { envelope: await sign(payload, key), payload };
}

export interface BuildResponseOptions {
  site: string;
  merchant: string;
  siteEpoch: string;
  connectorBuild: string;
  ok: boolean;
  body: unknown;
  ttlSeconds?: number;
  now?: number;
  nonce?: string;
}

export async function signResponse(opts: BuildResponseOptions, key: SigningKey): Promise<{ envelope: string; payload: ResponsePayload }> {
  const iat = Math.floor((opts.now ?? Date.now()) / 1000);
  const payload: ResponsePayload = {
    iss: 'connector',
    aud: 'surge-platform',
    site: opts.site,
    merchant: opts.merchant,
    site_epoch: opts.siteEpoch,
    connector_build: opts.connectorBuild,
    nonce: opts.nonce ?? randomUUID(),
    iat,
    exp: iat + (opts.ttlSeconds ?? DEFAULT_TTL_SECONDS),
    ok: opts.ok,
    body: opts.body,
  };
  return { envelope: await sign(payload, key), payload };
}

// ------------------------------------------------------------------ verifying

export interface VerifyOptions {
  /** Which side is verifying. A request arriving at the connector expects 'connector'. */
  expectedAudience: Audience;
  expectedSite: string;
  expectedMerchant: string;
  /** Requests only: the method actually about to run. Mismatch is a hard failure. */
  expectedMethod?: string;
  keys: KeyService;
  nonces: NonceStore;
  now?: number;
  clockSkewSec?: number;
}

export interface VerifiedEnvelope<B = unknown> {
  header: EnvelopeHeader;
  payload: EnvelopePayload<B>;
  kid: string;
}

export async function verify<B = unknown>(envelope: string, opts: VerifyOptions): Promise<VerifiedEnvelope<B>> {
  assertUnderCap(envelope);

  const parts = envelope.split('.');
  if (parts.length !== 3) throw new EnvelopeError('malformed', 'expected three dot-separated parts');
  const [headerB64, payloadB64, sigB64] = parts as [string, string, string];

  let header: EnvelopeHeader;
  try {
    header = JSON.parse(b64uDecode(headerB64).toString('utf8')) as EnvelopeHeader;
  } catch {
    throw new EnvelopeError('bad_header', 'header is not JSON');
  }
  if (header.alg !== ENVELOPE_ALG || header.typ !== ENVELOPE_TYP || header.v !== ENVELOPE_VERSION || typeof header.kid !== 'string') {
    throw new EnvelopeError('bad_header', `unacceptable header: ${JSON.stringify(header)}`);
  }

  const candidates = await opts.keys.verifyingKeys(header.kid);
  if (candidates.length === 0) throw new EnvelopeError('unknown_kid', header.kid);

  // Client B's key presented to Dose's site dies here, before any crypto runs.
  const forMerchant = candidates.filter((k) => k.merchant === opts.expectedMerchant);
  if (forMerchant.length === 0) throw new EnvelopeError('wrong_merchant', `${header.kid} is not a key for ${opts.expectedMerchant}`);

  const nowSec = Math.floor((opts.now ?? Date.now()) / 1000);
  const input = signingInput(headerB64, payloadB64);
  const sig = b64uDecode(sigB64);

  let matched: VerifyingKey | undefined;
  for (const k of forMerchant) {
    if (k.retiredAt != null && nowSec - k.retiredAt > PREVIOUS_KEY_GRACE_SECONDS) continue;
    const v = createVerify('SHA256');
    v.update(input);
    v.end();
    let ok = false;
    try {
      ok = v.verify({ key: jwkToPublic(k.publicJwk), dsaEncoding: 'ieee-p1363' }, sig);
    } catch {
      ok = false;
    }
    if (ok) {
      matched = k;
      break;
    }
  }
  if (!matched) throw new EnvelopeError('bad_signature', header.kid);

  let payload: EnvelopePayload<B>;
  try {
    payload = JSON.parse(b64uDecode(payloadB64).toString('utf8')) as EnvelopePayload<B>;
  } catch {
    throw new EnvelopeError('malformed', 'payload is not JSON');
  }

  if (payload.aud !== opts.expectedAudience) throw new EnvelopeError('wrong_audience', `${payload.aud} != ${opts.expectedAudience}`);
  if (payload.site !== opts.expectedSite) throw new EnvelopeError('wrong_site', `${payload.site} != ${opts.expectedSite}`);
  if (payload.merchant !== opts.expectedMerchant) throw new EnvelopeError('wrong_merchant', `${payload.merchant} != ${opts.expectedMerchant}`);

  const skew = opts.clockSkewSec ?? 30;
  if (payload.exp <= nowSec) throw new EnvelopeError('expired', `exp ${payload.exp} <= now ${nowSec}`);
  if (payload.iat > nowSec + skew) throw new EnvelopeError('issued_in_future', `iat ${payload.iat} > now ${nowSec} + ${skew}`);

  const ttl = Math.max(1, payload.exp - nowSec + skew);
  if (!(await opts.nonces.claim(`${payload.merchant}:${payload.nonce}`, ttl))) {
    throw new EnvelopeError('replayed_nonce', payload.nonce);
  }

  if (opts.expectedMethod !== undefined) {
    const method = (payload as RequestPayload).method;
    if (method !== opts.expectedMethod) throw new EnvelopeError('wrong_method', `${method} != ${opts.expectedMethod}`);
  }

  return { header, payload, kid: header.kid };
}

// ------------------------------------------------------------------- body cap

export function envelopeSize(envelope: string): number {
  return Buffer.byteLength(envelope, 'utf8');
}

/**
 * Measures the ENCODED envelope, which is what actually crosses the wire, not the raw
 * object. Called before sending as well as on receipt, so an over-cap request is
 * rejected before it is sent (Tier 1 suite 1).
 */
export function assertUnderCap(envelope: string, cap = BODY_CAP_BYTES): void {
  const size = envelopeSize(envelope);
  if (size > cap) throw new EnvelopeError('over_cap', `envelope is ${size} bytes, cap is ${cap}`);
}

/** Handy for the measurement the report has to carry. */
export function measure(envelope: string, cap = BODY_CAP_BYTES) {
  const bytes = envelopeSize(envelope);
  return { bytes, cap, percentOfCap: Math.round((bytes / cap) * 10000) / 100, underCap: bytes <= cap };
}

// --------------------------------------------------------------- misc helpers

/** Stable digest of an envelope, for the order journal and for recorded fixtures. */
export function envelopeDigest(envelope: string): string {
  return createHash('sha256').update(envelope, 'utf8').digest('hex');
}

/** Constant-time string compare, for anywhere a secret is compared. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}
