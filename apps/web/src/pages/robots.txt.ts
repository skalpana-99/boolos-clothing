import type { APIRoute } from 'astro';
import { env } from '../lib/env.ts';

/** Search engines may crawl the live shop only; every other environment asks them to stay out. */
export const GET: APIRoute = () => {
  const body = env.appEnv === 'live'
    ? [
        'User-agent: *',
        'Disallow: /cart',
        'Disallow: /checkout',
        'Disallow: /account',
        'Disallow: /orders',
        'Disallow: /search',
        'Disallow: /api/',
        `Sitemap: ${env.siteOrigin}/sitemap.xml`,
        '',
      ].join('\n')
    : 'User-agent: *\nDisallow: /\n';
  return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
};
