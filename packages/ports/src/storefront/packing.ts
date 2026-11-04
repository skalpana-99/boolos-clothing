/* Taken from Dose platform/packages/envelope/src/packing.ts (68f518ab), import path changed. */
/**
 * PACKED BODIES: how a signed call whose body would pass the 64 KB cap still fits (21-22 Sep, lane signing-build; DL-134).
 *
 * WHY. O5a caps the ENCODED envelope at 64 KB, in both directions, and keeps that cap as a contract bound (R4 B10).
 * On the unsigned path a site's reply is not capped at all, so nothing noticed that a quote for 98 twelve-can packs
 * answers 141 KB, a place_order for it ~85 KB, and an order_documents for it ~40 KB (DL-129). Those replies are
 * almost entirely repetition - the same item, warehouse, rate and pack id on every line - and deflate takes a
 * 141 KB quote to ~5 KB. So a body that would not fit PLAIN travels deflated, and the receiver opens it back into
 * exactly the object the plain body would have been. Nothing above the connector client sees the difference.
 *
 * THE FORM. The body of the signed payload becomes ONE key:
 *
 *     { "__packed__": { "enc": "zlib+base64", "bytes": <UTF-8 length of the JSON>, "data": "<base64 of zlib(JSON)>" } }
 *
 * where JSON is the body exactly as the plain payload would have carried it (JSON.stringify here, `json.dumps(...,
 * separators=(",", ":"), ensure_ascii=False)` on the connector - the same bytes for the same object). The signature
 * covers the PACKED form: a receiver verifies first and only then inflates, so nothing unauthenticated is ever
 * decompressed.
 *
 * WHEN. Only when the plain envelope would pass the cap. A body that fits is sent exactly as before, byte for byte,
 * so every recording, check and small call is unchanged; packing is what used to be an `over_cap` refusal.
 *
 * THE LIMITS. `bytes` is declared up front and checked twice: a declared size over MAX_UNPACKED_BYTES is refused
 * before any inflating, and the inflater is stopped at `bytes + 1` - so a small packed body cannot expand into a
 * large one (a zip bomb costs a length check). The inflated length must equal `bytes` exactly.
 */
import { deflateSync, inflateSync } from 'node:zlib';
import { EnvelopeError } from './envelope.ts';

export const PACKED_KEY = '__packed__' as const;
export const PACKED_ENCODING = 'zlib+base64' as const;

/**
 * The most a packed body may declare, and inflate to. 8 MiB is ~60 times the largest reply measured on 21 Sep (a
 * 98-pack quote, 141 KB); a body anywhere near it could not be packed under the cap anyway.
 */
export const MAX_UNPACKED_BYTES = 8 * 1024 * 1024;

export interface PackedBody {
  __packed__: { enc: typeof PACKED_ENCODING; bytes: number; data: string };
}

/** The packed form of `body`. Deterministic for a given zlib build; either side can open the other's. */
export function packBody(body: unknown): PackedBody {
  const raw = Buffer.from(JSON.stringify(body ?? null), 'utf8');
  if (raw.length > MAX_UNPACKED_BYTES) {
    throw new EnvelopeError('over_cap', `body is ${raw.length} bytes before packing, the most a packed body may carry is ${MAX_UNPACKED_BYTES}`);
  }
  return { [PACKED_KEY]: { enc: PACKED_ENCODING, bytes: raw.length, data: deflateSync(raw, { level: 9 }).toString('base64') } };
}

/** A body whose ONLY key is `__packed__`. No method's own answer has that shape. */
export function isPackedBody(body: unknown): body is PackedBody {
  return Boolean(body) && typeof body === 'object' && !Array.isArray(body) && Object.keys(body as object).length === 1 && PACKED_KEY in (body as object);
}

/**
 * The body a packed body stands for; any other body is returned as it is. A packed body that cannot be opened -
 * an unknown encoding, a declared size over the limit or not matching what inflates, bad base64, bad zlib, bad JSON -
 * is `malformed`: a genuine envelope whose contents cannot be read is never a result.
 */
export function unpackBody(body: unknown): unknown {
  if (!isPackedBody(body)) return body;
  const p = (body as PackedBody).__packed__ as { enc?: unknown; bytes?: unknown; data?: unknown } | null;
  if (!p || typeof p !== 'object' || p.enc !== PACKED_ENCODING || typeof p.data !== 'string') {
    throw new EnvelopeError('malformed', 'packed body: unknown encoding or no data');
  }
  const bytes = p.bytes;
  if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes < 0 || bytes > MAX_UNPACKED_BYTES) {
    throw new EnvelopeError('malformed', `packed body: declared size ${String(bytes)} is not 0..${MAX_UNPACKED_BYTES}`);
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(p.data)) throw new EnvelopeError('malformed', 'packed body: data is not base64');
  let raw: Buffer;
  try {
    raw = inflateSync(Buffer.from(p.data, 'base64'), { maxOutputLength: bytes + 1 });
  } catch {
    throw new EnvelopeError('malformed', 'packed body: does not inflate within its declared size');
  }
  if (raw.length !== bytes) throw new EnvelopeError('malformed', `packed body: inflated to ${raw.length} bytes, declared ${bytes}`);
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw new EnvelopeError('malformed', 'packed body: not JSON once inflated');
  }
}
