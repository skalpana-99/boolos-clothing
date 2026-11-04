import { createHmac, timingSafeEqual } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { isSecureOrigin } from './env.ts';
import { site } from './site.ts';

/*
 * Dev tags: hidden `data-sc-id="<site>:<component>:<page>"` attributes on page parts, printed ONLY for a browser
 * that opened a signed dev link from the dashboard (cookie sc_dev). The public never gets them. The browser extension
 * reads the tags and draws the clickable markers. Without DEV_TAG_SECRET the feature is off.
 */
const COOKIE = 'sc_dev';
const secret = () => process.env.DEV_TAG_SECRET ?? '';

const sign = (siteId: string, exp: number) => createHmac('sha256', secret()).update(`dev-tags:${siteId}:${exp}`).digest('base64url');

function valid(siteId: string, exp: number, sig: string): boolean {
  if (!secret() || siteId !== site().id || !Number.isInteger(exp) || exp * 1000 < Date.now()) return false;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(siteId, exp));
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Check a dev link; on success set the cookie for the rest of its lifetime. */
export function acceptDevLink(url: URL, cookies: AstroCookies): boolean {
  const siteId = url.searchParams.get('site') ?? '';
  const exp = Number(url.searchParams.get('exp'));
  const sig = url.searchParams.get('sig') ?? '';
  if (!valid(siteId, exp, sig)) return false;
  cookies.set(COOKIE, `${siteId}.${exp}.${sig}`, { path: '/', httpOnly: true, sameSite: 'lax', secure: isSecureOrigin(), maxAge: Math.max(0, exp - Math.floor(Date.now() / 1000)) });
  return true;
}

export function devTagsOn(cookies: AstroCookies): boolean {
  const v = cookies.get(COOKIE)?.value;
  if (!v) return false;
  const [siteId, exp, sig] = v.split('.');
  return valid(siteId ?? '', Number(exp), sig ?? '');
}

/** The tag for one part of a page, or undefined when tags are off. The site's `look.devTagPrefix` goes before the name. */
export const devTag = (on: boolean, component: string, page: string) => (on ? `${site().id}:${site().look.devTagPrefix}${component}:${page}` : undefined);

/** For library components (`devTag` prop): a tagger for this page, or undefined when tags are off for this browser. */
export const tagger = (cookies: AstroCookies, page: string) => (devTagsOn(cookies) ? (component: string) => devTag(true, component, page)! : undefined);
