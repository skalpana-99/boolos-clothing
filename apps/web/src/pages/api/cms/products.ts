import type { APIRoute } from 'astro';
import { createHash, timingSafeEqual } from 'node:crypto';
import { erpCatalogue } from '../../../lib/content-images.ts';
import { shop } from '../../../lib/shop.ts';
import { env } from '../../../lib/env.ts';

/**
 * The CMS's pickers read the shop's products here (uid, handle, name and ERP photos, as absolute addresses so the CMS
 * admin can show them), with the ERP's collections, categories (product types) and running deals. Only the CMS may call it: the same
 * secret as the publish ping.
 */
export const GET: APIRoute = async ({ request }) => {
  const given = createHash('sha256').update(request.headers.get('x-cms-secret') ?? '').digest();
  const expected = createHash('sha256').update(env.cmsRefreshSecret).digest();
  if (!timingSafeEqual(given, expected)) return new Response('Forbidden', { status: 403 });
  shop(); // builds the ports (and the catalogue the picker reads) on the first call
  const [catalogue, collections, deals] = await Promise.all([erpCatalogue(), shop().getCollections(), shop().getDeals()]);
  const products = catalogue.map((p) => ({
    uid: p.uid,
    handle: p.handle,
    title: p.title,
    images: p.images.map((i) => ({ url: new URL(i.url, env.siteOrigin).href, alt: i.alt })),
  }));
  const categories = [...new Set(catalogue.map((p) => p.productType).filter((t): t is string => !!t))].sort().map((t) => ({ handle: t, title: t }));
  return new Response(JSON.stringify({ products, collections: collections.map((c) => ({ handle: c.handle, title: c.title })), categories, deals: deals.map((d) => ({ handle: d.id, title: d.title })) }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
};
