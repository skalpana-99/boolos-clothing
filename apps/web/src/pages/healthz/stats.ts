import type { APIRoute } from 'astro';
import { createHash, timingSafeEqual } from 'node:crypto';
import { stats } from '../../lib/stats.ts';
import { shop } from '../../lib/shop.ts';
import { env } from '../../lib/env.ts';

/** Counters for the dashboard's monitor. Needs `authorization: Bearer <STATS_TOKEN>`; without STATS_TOKEN set it does not exist. */
export const GET: APIRoute = async ({ request }) => {
  const token = process.env.STATS_TOKEN ?? '';
  if (!token) return new Response('Not found', { status: 404 });
  const given = createHash('sha256').update((request.headers.get('authorization') ?? '').replace(/^Bearer /, '')).digest();
  if (!timingSafeEqual(given, createHash('sha256').update(token).digest())) return new Response('Forbidden', { status: 403 });
  // The feed sync's last run, for the dashboard: when, how it went, how long, the cursor, and the last good run.
  const feed = shop().feedSync;
  const erpSync = feed ? await feed.status().catch((err: unknown) => ({ error: err instanceof Error ? err.message : String(err) })) : null;
  return new Response(JSON.stringify({ ...stats, adapter: shop().adapter, environment: env.appEnv, erpSync }), {
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
};
