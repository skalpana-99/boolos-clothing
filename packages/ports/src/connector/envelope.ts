import { createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign, type JsonWebKey, type KeyObject } from 'node:crypto';

/*
 * Signs requests to the Surge Cloud ERP connector (see connector/surge_site_connector/core/envelope.py for the checks).
 * ES256 (ECDSA P-256 + SHA-256), signature as raw r||s (JWS style), one key per scope. Only the site holds private keys;
 * the ERP holds the public halves and never signs anything.
 */

export const SCOPES = ['read', 'quote', 'orders'] as const;
export type Scope = (typeof SCOPES)[number];

export const METHOD_SCOPES: Record<string, Scope> = {
  health: 'read',
  catalogue: 'read',
  delivery_options: 'read',
  payment_status: 'read',
  quote_cart: 'quote',
  payment_initiate: 'quote',
  place_order: 'orders',
  customer_upsert: 'orders',
};

export const ENVELOPE_TTL_SECONDS = 60;

export interface SigningKey {
  kid: string;
  key: KeyObject;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/**
 * Parse ERP_SIGNING_KEYS: {"read": {"kid": "...", "jwk": {private JWK}}, "quote": ..., "orders": ...}, as JSON or as
 * base64 of that JSON (base64 survives shells and .env files that strip quotes).
 */
export function loadSigningKeys(value: string, merchant: string): Record<Scope, SigningKey> {
  let raw: Record<string, { kid?: string; jwk?: JsonWebKey }>;
  try {
    const json = value.trim().startsWith('{') ? value : Buffer.from(value.trim(), 'base64').toString('utf8');
    raw = JSON.parse(json);
  } catch {
    throw new Error('ERP_SIGNING_KEYS is not valid JSON');
  }
  const out = {} as Record<Scope, SigningKey>;
  for (const scope of SCOPES) {
    const k = raw[scope];
    if (!k?.kid || !k.jwk?.d) throw new Error(`ERP_SIGNING_KEYS has no private key for scope "${scope}"`);
    const m = k.kid.match(/^(.+)\.(read|quote|orders)\.(\d+)$/);
    if (!m || m[1] !== merchant || m[2] !== scope) throw new Error(`key id ${k.kid} must be ${merchant}.${scope}.<n>`);
    out[scope] = { kid: k.kid, key: createPrivateKey({ key: k.jwk, format: 'jwk' }) };
  }
  return out;
}

export interface EnvelopeClaims {
  site: string;
  merchant: string;
  method: string;
  body: unknown;
  now?: Date;
}

/** Build the signed envelope for one request. A fresh nonce every time, so a retry is never a replay. */
export function signEnvelope(key: SigningKey, c: EnvelopeClaims): string {
  const iat = Math.floor((c.now ?? new Date()).getTime() / 1000);
  const header = b64url(JSON.stringify({ alg: 'ES256', typ: 'surge/site', v: 1, kid: key.kid }));
  const payload = b64url(
    JSON.stringify({ iss: 'surge-site', aud: 'surge-site-connector', site: c.site, merchant: c.merchant, method: c.method, nonce: randomUUID(), iat, exp: iat + ENVELOPE_TTL_SECONDS, body: c.body }),
  );
  const sig = sign('sha256', Buffer.from(`${header}.${payload}`), { key: key.key, dsaEncoding: 'ieee-p1363' });
  return `${header}.${payload}.${b64url(sig)}`;
}

/** Make a key set for a new site: private halves for the site (Railway variable), public halves for the ERP team. */
export function generateKeySet(merchant: string, n = 1) {
  const privateKeys: Record<string, { kid: string; jwk: JsonWebKey }> = {};
  const publicKeys: Record<string, { merchant: string; scope: Scope; jwk: JsonWebKey }> = {};
  for (const scope of SCOPES) {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const kid = `${merchant}.${scope}.${n}`;
    const jwk = privateKey.export({ format: 'jwk' });
    privateKeys[scope] = { kid, jwk };
    const { kty, crv, x, y } = createPublicKey(privateKey).export({ format: 'jwk' });
    publicKeys[kid] = { merchant, scope, jwk: { kty, crv, x, y } };
  }
  return { privateKeys, publicKeys };
}
