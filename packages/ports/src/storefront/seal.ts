/*
 * Sealing: JWE compact, ECDH-ES (direct key agreement) + A256GCM, RFC 7518 4.6 Concat KDF. Taken from Dose's
 * platform/packages/envelope/src/unseal.ts (Dose 1a6600ce), the receiving half of the connector's sealing.py, plus a
 * `seal` for the key tool (scripts/queue-keys.mjs seals the push key to Surge's handover key) and the tests.
 *
 * Why the queue seals: a signed event proves WHO wrote it; sealing decides WHO MAY READ it. On a queue a batch sits at
 * rest, readable by anything with sqs:ReceiveMessage, and carries prices, item codes and stock. The ERP site holds only
 * the PUBLIC half of the sync worker's seal key (scope `platform-seal`), so it can seal and never open.
 *
 * The Concat KDF's length prefixes ARE the construction: drop them and you still get 32 bytes that match nothing.
 * test/storefront-push.test.ts opens Dose's sealed vectors (made by the connector's Python) to pin it.
 */
import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, randomBytes, type JsonWebKey } from 'node:crypto';

export const SEAL_ALG = 'ECDH-ES';
export const SEAL_ENC = 'A256GCM';
export const SEAL_TYP = 'surge/sealed';

export type UnsealFailure = 'malformed' | 'bad_header' | 'wrapped_key' | 'bad_epk' | 'did_not_open';

export class UnsealError extends Error {
  reason: UnsealFailure;
  constructor(reason: UnsealFailure, message?: string) {
    super(message ?? reason);
    this.name = 'UnsealError';
    this.reason = reason;
  }
}

export interface SealedHeader {
  alg: string;
  enc: string;
  typ?: string;
  kid?: string;
  /** In the clear, and authenticated once the token opens. */
  tenant?: string;
  merchant?: string;
  epk: JsonWebKey;
  [k: string]: unknown;
}

const b64u = (s: string) => Buffer.from(s, 'base64url');

/** RFC 7518 4.6.2 Concat KDF, SHA-256, one round, AlgorithmID = enc, empty PartyU/PartyV. */
function concatKdf(shared: Buffer): Buffer {
  const prefixed = (v: Buffer) => {
    const l = Buffer.alloc(4);
    l.writeUInt32BE(v.length, 0);
    return Buffer.concat([l, v]);
  };
  const keyLen = Buffer.alloc(4);
  keyLen.writeUInt32BE(256, 0);
  return createHash('sha256')
    .update(Buffer.concat([Buffer.from([0, 0, 0, 1]), shared, prefixed(Buffer.from(SEAL_ENC, 'ascii')), prefixed(Buffer.alloc(0)), prefixed(Buffer.alloc(0)), keyLen]))
    .digest();
}

/** The protected header, unopened. Nothing in it is trusted until `unseal` succeeds. */
export function sealedHeader(token: string): SealedHeader {
  const parts = token.split('.');
  if (parts.length !== 5) throw new UnsealError('malformed', `a sealed token has five segments, got ${parts.length}`);
  let header: SealedHeader;
  try {
    header = JSON.parse(b64u(parts[0]).toString('utf8'));
  } catch {
    throw new UnsealError('malformed', 'the protected header is not base64url JSON');
  }
  if (!header || typeof header !== 'object') throw new UnsealError('malformed', 'the protected header is not an object');
  return header;
}

/** Is this body a sealed token at all (five parts, empty key segment, our alg/enc)? */
export function looksSealed(body: string): boolean {
  const parts = body.split('.');
  if (parts.length !== 5 || parts[1] !== '') return false;
  try {
    const h = JSON.parse(b64u(parts[0]).toString('utf8'));
    return h?.alg === SEAL_ALG && h?.enc === SEAL_ENC;
  } catch {
    return false;
  }
}

/** Open a sealed token with the receiver's private JWK. Throws UnsealError; one reason for wrong key and tampering. */
export function unseal(token: string, privateJwk: JsonWebKey): Buffer {
  const parts = token.split('.');
  if (parts.length !== 5) throw new UnsealError('malformed', `a sealed token has five segments, got ${parts.length}`);
  const [protectedHeader, encryptedKey, iv, ciphertext, tag] = parts;
  if (encryptedKey !== '') throw new UnsealError('wrapped_key', 'ECDH-ES carries no wrapped key');
  const header = sealedHeader(token);
  if (header.alg !== SEAL_ALG || header.enc !== SEAL_ENC) throw new UnsealError('bad_header', `unexpected alg/enc: ${String(header.alg)}/${String(header.enc)}`);
  if (!header.epk || header.epk.kty !== 'EC' || header.epk.crv !== 'P-256') throw new UnsealError('bad_epk', 'the ephemeral key is not an EC P-256 public key');
  let shared: Buffer;
  try {
    // Building the key object checks the point is on the curve (the invalid-curve check).
    shared = diffieHellman({ privateKey: createPrivateKey({ key: privateJwk, format: 'jwk' }), publicKey: createPublicKey({ key: header.epk, format: 'jwk' }) });
  } catch (err) {
    throw new UnsealError('bad_epk', `key agreement failed: ${(err as Error).name}`);
  }
  try {
    const d = createDecipheriv('aes-256-gcm', concatKdf(shared), b64u(iv));
    // The AAD is the encoded header exactly as it arrived.
    d.setAAD(Buffer.from(protectedHeader, 'ascii'));
    d.setAuthTag(b64u(tag));
    return Buffer.concat([d.update(b64u(ciphertext)), d.final()]);
  } catch {
    throw new UnsealError('did_not_open', 'this token did not open under that key');
  }
}

/** Seal `plaintext` to a P-256 public JWK, with a fresh ephemeral key. `extra` goes into the protected header. */
export function seal(plaintext: string | Buffer, publicJwk: JsonWebKey, extra: Record<string, unknown> = {}): string {
  const eph = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const e = eph.publicKey.export({ format: 'jwk' });
  const header = { alg: SEAL_ALG, enc: SEAL_ENC, ...extra, epk: { kty: 'EC', crv: 'P-256', x: e.x, y: e.y } };
  const shared = diffieHellman({ privateKey: eph.privateKey, publicKey: createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: publicJwk.x, y: publicJwk.y }, format: 'jwk' }) });
  const h = Buffer.from(JSON.stringify(header)).toString('base64url');
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', concatKdf(shared), iv);
  c.setAAD(Buffer.from(h, 'ascii'));
  const ct = Buffer.concat([c.update(typeof plaintext === 'string' ? Buffer.from(plaintext, 'utf8') : plaintext), c.final()]);
  return [h, '', iv.toString('base64url'), ct.toString('base64url'), c.getAuthTag().toString('base64url')].join('.');
}
