import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { clientIp } from '@surge/ports';
import { env, isSecureOrigin } from './env.ts';

/*
 * The shopper's session: a random id in a signed, HttpOnly cookie. The id is all the ports need;
 * the cart, contact details and sign-in state live in the ports' store, never in the cookie.
 */
const COOKIE = 'sc_session';
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days

const sign = (id: string) => createHmac('sha256', env.sessionSecret).update(id).digest('base64url');

function verify(value: string | undefined): string | null {
  if (!value) return null;
  const [id, sig] = value.split('.');
  if (!id || !sig || !/^[A-Za-z0-9_-]{22,}$/.test(id)) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(id));
  return a.length === b.length && timingSafeEqual(a, b) ? id : null;
}

/** The session id from the cookie, making a new one (and setting the cookie) when missing or tampered with. */
export function sessionId(cookies: AstroCookies): string {
  const existing = verify(cookies.get(COOKIE)?.value);
  if (existing) return existing;
  const id = randomBytes(18).toString('base64url');
  cookies.set(COOKIE, `${id}.${sign(id)}`, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureOrigin(),
    maxAge: MAX_AGE,
  });
  return id;
}

/**
 * The shopper for a ports call. Pages that send link emails (sign-up, "forgot password", "send the link again") also
 * pass the request, so the ports can limit those per IP: the IP comes from X-Forwarded-For only behind trusted
 * proxies (TRUSTED_PROXY_HOPS), else from the connection (see @surge/ports clientIp).
 */
export function shopper(cookies: AstroCookies, from?: { request: Request; clientAddress: () => string }) {
  const ip = from ? clientIp({ forwardedFor: from.request.headers.get('x-forwarded-for'), clientAddress: from.clientAddress, trustedHops: env.trustedProxyHops }) : undefined;
  return { sessionId: sessionId(cookies), ...(ip ? { ip } : {}) };
}
