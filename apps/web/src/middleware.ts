import { defineMiddleware } from 'astro:middleware';
import { count } from './lib/stats.ts';
import { startBackgroundJobs } from './lib/shop.ts';
import { env } from './lib/env.ts';
import { cms } from './lib/cms.ts';
import { isPreview } from './lib/preview.ts';
import { findRedirect } from './lib/redirects.ts';
import { compressed } from './lib/compress.ts';

/*
 * Headers on every response:
 *   - pages about one shopper (basket, checkout, account, orders, API answers) are never cached by browsers or proxies;
 *   - basic security headers: no MIME sniffing, a careful referrer policy, and no framing (stops click-jacking);
 *   - outside live, nothing is indexed by search engines (pages, sitemap, API; static files are covered by robots.txt).
 */
const PRIVATE = /^\/(cart|checkout|account|orders|api|mock-gateway|dev-tags)(\/|$)/;

/** A page whose address an editor redirected in Strapi goes to its new address (query string kept). */
async function redirected(ctx: Parameters<Parameters<typeof defineMiddleware>[0]>[0]): Promise<Response | null> {
  const { pathname, search } = ctx.url;
  if (!['GET', 'HEAD'].includes(ctx.request.method) || pathname.startsWith('/api/') || pathname.startsWith('/_')) return null;
  const hit = findRedirect(await cms.redirects(), pathname);
  if (!hit) return null;
  // Counted in Strapi, so editors see which redirects are still used; never waited for.
  fetch(`${env.cmsUrl}/api/redirects/hit`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ from: hit.from }), signal: AbortSignal.timeout(2000),
  }).catch(() => {});
  return ctx.redirect(`${hit.to}${search}`, hit.statusCode);
}

// The CMS admin's address (its Preview panel frames the shop); the server-side CMS address when no public one is set.
const cmsOrigin = (() => { try { return new URL(process.env.CMS_PUBLIC_URL || env.cmsUrl).origin; } catch { return ''; } })();

export const onRequest = defineMiddleware(async (ctx, next) => {
  startBackgroundJobs(); // once: the feed sync job (lib/shop.ts); never waited for
  let res: Response;
  try {
    res = (await redirected(ctx)) ?? (await next());
  } catch (err) {
    count(500);
    throw err;
  }
  if (ctx.url.pathname !== '/healthz/stats' && ctx.url.pathname !== '/livez') count(res.status);
  const h = res.headers;
  if (PRIVATE.test(ctx.url.pathname) || ctx.cookies.has('sc_dev')) h.set('cache-control', 'no-store'); // tagged pages never reach a cache
  else if (!h.has('cache-control') && (h.get('content-type') ?? '').startsWith('text/html')) {
    // Public storefront pages reflect live ERP prices and stock; stop browsers and proxies serving stale HTML.
    h.set('cache-control', 'no-store');
  }
  h.append('vary', 'Cookie');
  h.set('x-content-type-options', 'nosniff');
  // Order pages carry a secret link: never pass it on to other sites.
  h.set('referrer-policy', ctx.url.pathname.startsWith('/orders/') ? 'no-referrer' : 'strict-origin-when-cross-origin');
  // Only a signed preview link may be shown inside the CMS's Preview panel; nothing else may be framed.
  if (isPreview(ctx.url) && cmsOrigin) {
    h.set('content-security-policy', `frame-ancestors ${cmsOrigin}`);
    h.set('cache-control', 'no-store');
    h.set('x-robots-tag', 'noindex, nofollow');
  } else h.set('x-frame-options', 'DENY');
  h.set('permissions-policy', 'camera=(), microphone=(), geolocation=()');
  if (env.appEnv !== 'live') h.set('x-robots-tag', 'noindex, nofollow');
  return compressed(ctx.request, res, PRIVATE.test(ctx.url.pathname));
});
