import { defineMiddleware } from 'astro:middleware';
import { count } from './lib/stats.ts';
import { startBackgroundJobs } from './lib/shop.ts';
import { env } from './lib/env.ts';

/*
 * Headers on every response:
 *   - pages about one shopper (basket, checkout, account, orders, API answers) are never cached by browsers or proxies;
 *   - basic security headers: no MIME sniffing, a careful referrer policy, and no framing (stops click-jacking);
 *   - outside live, nothing is indexed by search engines (pages, sitemap, API; static files are covered by robots.txt).
 */
const PRIVATE = /^\/(cart|checkout|account|orders|api|mock-gateway|dev-tags)(\/|$)/;

export const onRequest = defineMiddleware(async (ctx, next) => {
  startBackgroundJobs(); // once: the feed sync job (lib/shop.ts); never waited for
  let res: Response;
  try {
    res = await next();
  } catch (err) {
    count(500);
    throw err;
  }
  if (ctx.url.pathname !== '/healthz/stats' && ctx.url.pathname !== '/livez') count(res.status);
  const h = res.headers;
  if (PRIVATE.test(ctx.url.pathname) || ctx.cookies.has('sc_dev')) h.set('cache-control', 'no-store'); // tagged pages never reach a cache
  h.append('vary', 'Cookie');
  h.set('x-content-type-options', 'nosniff');
  // Order pages carry a secret link: never pass it on to other sites.
  h.set('referrer-policy', ctx.url.pathname.startsWith('/orders/') ? 'no-referrer' : 'strict-origin-when-cross-origin');
  h.set('x-frame-options', 'DENY');
  h.set('permissions-policy', 'camera=(), microphone=(), geolocation=()');
  if (env.appEnv !== 'live') h.set('x-robots-tag', 'noindex, nofollow');
  return res;
});
