/*
 * Draft preview links from Strapi's Preview panel (reusable; the CMS side is apps/cms/src/preview). A link carries
 * `?preview=<expiry>.<signature>`, an HMAC (SHA-256) of the page address and expiry, keyed with previewKey(CMS_REFRESH_SECRET):
 * a key of its own made from the secret the CMS and shop already share. A valid, unexpired one shows the saved draft instead of the published page, never cached or indexed, and may be framed by the CMS.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_SECONDS = 60 * 60 * 24; // a link that claims to live longer than a day was not made by us

/** The signing key, made from the shared secret (empty when that is not set: preview off). */
export const previewKey = (shared: string) => (shared ? createHmac('sha256', shared).update('draft-preview').digest('hex') : '');
const KEY = previewKey(process.env.CMS_REFRESH_SECRET ?? '');

/** True when `url` carries a valid preview signature for its own path. */
export function isPreview(url: URL, secret = KEY, now = Date.now()): boolean {
  const value = url.searchParams.get('preview');
  if (!secret || !value) return false;
  const [expText, sig] = value.split('.');
  const exp = Number(expText);
  const left = exp - now / 1000;
  if (!Number.isInteger(exp) || !sig || left <= 0 || left > MAX_SECONDS) return false;
  const want = createHmac('sha256', secret).update(`${url.pathname}:${exp}`).digest();
  const got = Buffer.from(sig, 'base64url');
  return got.length === want.length && timingSafeEqual(got, want);
}
