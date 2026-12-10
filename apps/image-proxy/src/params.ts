import { HttpError } from './errors.js';
import type { Config } from './config.js';

export type OutputFormat = 'webp' | 'avif' | 'jpeg' | 'png' | 'gif';
export type Fit = 'cover' | 'contain' | 'fill' | 'inside' | 'outside';

const FITS: readonly string[] = ['cover', 'contain', 'fill', 'inside', 'outside'];
const ALLOWED_QUERY_KEYS = ['w', 'h', 'q', 'f', 'fit'] as const;

export interface TransformParams {
  width?: number;
  height?: number;
  quality?: number;
  format?: OutputFormat;
  fit: Fit;
}

function parsePositiveInt(value: string, name: string, max: number): number {
  if (!/^\d{1,6}$/.test(value)) {
    throw new HttpError(400, `${name} must be a positive integer`);
  }
  const n = Number(value);
  if (n < 1 || n > max) {
    throw new HttpError(400, `${name} must be between 1 and ${max}`);
  }
  return n;
}

/**
 * Parses the recognized transform query params (w, h, q, f, fit).
 *
 * Returns null only when the query string is entirely empty, meaning the
 * source is passed through untouched. Any UNKNOWN key is rejected with 400
 * rather than ignored: a silently-ignored `?width=800` (a typo for `w`) would
 * otherwise ship the full-size original and pin it at the edge for a year, and
 * junk keys (utm_*, cache-busters) would each mint a distinct cached variant.
 * Out-of-range values are rejected (not clamped) so every cached URL variant
 * is one the caller deliberately constructed.
 */
export function parseParams(
  query: Record<string, string | undefined>,
  cfg: Config,
): TransformParams | null {
  const keys = Object.keys(query);
  const unknown = keys.filter((k) => !ALLOWED_QUERY_KEYS.includes(k as (typeof ALLOWED_QUERY_KEYS)[number]));
  if (unknown.length > 0) {
    throw new HttpError(400, `unknown query parameter(s): ${unknown.join(', ')}`);
  }
  if (keys.length === 0) {
    return null;
  }

  const { w, h, q, f, fit } = query;
  const params: TransformParams = { fit: 'cover' };

  if (w !== undefined) params.width = parsePositiveInt(w, 'w', cfg.maxWidth);
  if (h !== undefined) params.height = parsePositiveInt(h, 'h', cfg.maxHeight);
  if (q !== undefined) params.quality = parsePositiveInt(q, 'q', 100);

  if (f !== undefined) {
    const format = f.toLowerCase() === 'jpg' ? 'jpeg' : f.toLowerCase();
    if (!cfg.allowedFormats.has(format)) {
      throw new HttpError(400, `f must be one of: ${[...cfg.allowedFormats].join(', ')}`);
    }
    params.format = format as OutputFormat;
  }

  if (fit !== undefined) {
    if (!FITS.includes(fit)) {
      throw new HttpError(400, `fit must be one of: ${FITS.join(', ')}`);
    }
    params.fit = fit as Fit;
  }

  return params;
}
