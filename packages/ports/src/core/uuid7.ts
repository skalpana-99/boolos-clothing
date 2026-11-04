import { randomBytes } from 'node:crypto';

/**
 * A UUIDv7: 48-bit big-endian Unix milliseconds, version 7, variant 10, 74 random bits (RFC 9562). Order ids use it
 * because the ERP connector keys its order ledger on a UUIDv7 and refuses any other kind (storefront_connector uid.py).
 */
export function uuidv7(now: number = Date.now()): string {
  const b = randomBytes(16);
  const ms = BigInt(now) & 0xffffffffffffn;
  for (let i = 0; i < 6; i++) b[i] = Number((ms >> BigInt(8 * (5 - i))) & 0xffn);
  b[6] = (b[6] & 0x0f) | 0x70;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** True for a UUIDv7 (version 7, variant 10). */
export const isUuidv7 = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(s);
