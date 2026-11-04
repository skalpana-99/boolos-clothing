import type { APIRoute } from 'astro';
import { env } from '../lib/env.ts';
import { shop } from '../lib/shop.ts';

/*
 * The sitemap: home, collections, every product (from the ERP side), info pages and policies.
 * Built on request so new products show up without a rebuild.
 */
const PAGES = ['/pages/innerwear-deals', '/pages/size-guide', '/pages/faq', '/pages/about', '/pages/contact', '/pages/track-order'];
const POLICIES = ['shipping-policy', 'refund-policy', 'privacy-policy', 'terms-of-service'];
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export const GET: APIRoute = async () => {
  const [collections, all] = await Promise.all([shop().getCollections(), shop().browse({})]);
  const urls = [
    '/',
    ...collections.filter((c) => c.productUids.length > 0).map((c) => `/collections/${c.handle}`),
    ...all.products.map((p) => `/products/${p.handle}`),
    ...PAGES,
    ...POLICIES.map((h) => `/policies/${h}`),
  ];
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${esc(env.siteOrigin + u)}</loc></url>`)
    .join('\n')}\n</urlset>\n`;
  return new Response(body, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=900' } });
};
