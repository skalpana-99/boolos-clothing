import type { APIRoute } from 'astro';
import { MOCK_SDK_SOURCE } from '@surge/ports/mock-gateway';
import { shop } from '../../lib/shop.ts';

/** The fake PAYable SDK. Exists only when the site runs the mock adapter. */
export const GET: APIRoute = () => {
  if (!shop().mock) return new Response('Not found', { status: 404 });
  return new Response(MOCK_SDK_SOURCE, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' } });
};
