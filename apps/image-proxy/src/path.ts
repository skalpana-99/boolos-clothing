import { HttpError } from './errors.js';
import type { Config } from './config.js';

// Control characters (C0 range + DEL) have no business in an image path.
function hasControlChars(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/**
 * Throws unless `target` is on the configured upstream origin and under an
 * allowed path prefix. Shared by the initial resolve and by the redirect
 * guard in origin.ts so both apply exactly the same origin-lock.
 */
export function assertAllowedUpstream(target: URL, cfg: Config): void {
  if (target.origin !== cfg.strapiUrl.origin) {
    throw new HttpError(403, 'path resolves outside the configured origin');
  }
  // Compare against the DECODED pathname: WHATWG URL leaves %2f/%5c and their
  // encoded `..` neighbours untouched, so `/uploads/a%2f..%2f..%2fadmin/x` would
  // otherwise slip past a raw startsWith('/uploads/') and be forwarded verbatim
  // to an upstream that decodes it back into a traversal.
  let decoded: string;
  try {
    decoded = decodeURIComponent(target.pathname);
  } catch {
    throw new HttpError(400, 'invalid percent-encoding in path');
  }
  if (decoded.includes('\\') || decoded.includes('/../') || decoded.endsWith('/..')) {
    throw new HttpError(400, 'path traversal is not allowed');
  }
  if (!cfg.allowedPathPrefixes.some((prefix) => decoded.startsWith(prefix))) {
    throw new HttpError(403, 'path is not within an allowed prefix');
  }
}

/**
 * Resolves the request path (everything after the base path) against the
 * configured upstream origin, and rejects anything that escapes it.
 *
 * Safety layering, in order:
 *  - raw encoded separators (%2f/%2F/%5c/%5C) are rejected up front, since a
 *    legitimate Strapi filename never contains one and they are the classic
 *    way to smuggle a traversal past URL normalization;
 *  - WHATWG `new URL()` then normalizes real dot segments and resolves
 *    protocol-relative paths to a concrete origin;
 *  - assertAllowedUpstream enforces the origin + prefix lock on the decoded path.
 */
export function resolveUpstreamUrl(rest: string, cfg: Config): URL {
  if (rest === '' || rest === '/') {
    throw new HttpError(404, 'no image path given');
  }
  if (!rest.startsWith('/')) rest = `/${rest}`;
  // Backslashes are treated as path separators by the URL parser in
  // http(s) URLs; reject them (and control chars) outright.
  if (rest.includes('\\') || hasControlChars(rest)) {
    throw new HttpError(400, 'invalid characters in path');
  }
  if (/%2f|%5c/i.test(rest)) {
    throw new HttpError(400, 'encoded path separators are not allowed');
  }

  let target: URL;
  try {
    target = new URL(rest, cfg.strapiUrl);
  } catch {
    throw new HttpError(400, 'invalid path');
  }

  assertAllowedUpstream(target, cfg);

  target.search = '';
  target.hash = '';
  return target;
}
