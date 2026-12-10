import type { APIRoute } from 'astro';
import { cms } from '../lib/cms.ts';
import { env } from '../lib/env.ts';
import { shop } from '../lib/shop.ts';

/*
 * The sitemap: home, collections, every product (from the ERP side), every published Strapi page and the policies.
 * Built on request so new products and pages show up without a rebuild. If Strapi can't be reached, the shop's own pages are listed.
 */
const FALLBACK_PAGES = ['/pages/faq', '/pages/about', '/pages/contact', '/pages/track-order'];
const POLICIES = ['shipping-policy', 'refund-policy', 'privacy-policy', 'terms-of-service'];
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export const GET: APIRoute = async () => {
  const [collections, all, slugs] = await Promise.all([shop().getCollections(), shop().browse({}), cms.pageSlugs()]);
  const pages = (slugs ?? []).filter((s) => s && s !== 'home').map((s) => `/pages/${encodeURIComponent(s)}`);
  const urls = [
    '/',
    ...collections.filter((c) => c.productUids.length > 0).map((c) => `/collections/${c.handle}`),
    ...all.products.map((p) => `/products/${p.handle}`),
    ...new Set([...FALLBACK_PAGES, ...pages]),
    ...POLICIES.map((h) => `/policies/${h}`),
  ];
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${esc(env.siteOrigin + u)}</loc></url>`)
    .join('\n')}\n</urlset>\n`;
  return new Response(body, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=900' } });
};
