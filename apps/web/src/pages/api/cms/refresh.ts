import type { APIRoute } from 'astro';
import { createHash, timingSafeEqual } from 'node:crypto';
import { clearCmsCache } from '../../../lib/cms.ts';
import { env } from '../../../lib/env.ts';

/** Strapi calls this after an editor publishes, so new content shows at once. */
export const POST: APIRoute = ({ request }) => {
  const given = createHash('sha256').update(request.headers.get('x-cms-secret') ?? '').digest();
  const expected = createHash('sha256').update(env.cmsRefreshSecret).digest();
  if (!timingSafeEqual(given, expected)) return new Response('Forbidden', { status: 403 });
  clearCmsCache();
  return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } });
};
