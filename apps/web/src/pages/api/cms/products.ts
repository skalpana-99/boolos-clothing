import type { APIRoute } from 'astro';
import { createHash, timingSafeEqual } from 'node:crypto';
import { erpCatalogue } from '../../../lib/content-images.ts';
import { shop } from '../../../lib/shop.ts';
import { env } from '../../../lib/env.ts';

/**
 * The CMS's product picker reads the shop's products here (uid, handle, name and ERP photos, as absolute addresses so
 * the CMS admin can show them). Only the CMS may call it: the same secret as the publish ping.
 */
export const GET: APIRoute = async ({ request }) => {
  const given = createHash('sha256').update(request.headers.get('x-cms-secret') ?? '').digest();
  const expected = createHash('sha256').update(env.cmsRefreshSecret).digest();
  if (!timingSafeEqual(given, expected)) return new Response('Forbidden', { status: 403 });
  shop(); // builds the ports (and the catalogue the picker reads) on the first call
  const products = (await erpCatalogue()).map((p) => ({
    uid: p.uid,
    handle: p.handle,
    title: p.title,
    images: p.images.map((i) => ({ url: new URL(i.url, env.siteOrigin).href, alt: i.alt })),
  }));
  return new Response(JSON.stringify({ products }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
};
