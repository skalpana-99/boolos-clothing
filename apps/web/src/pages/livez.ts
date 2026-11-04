import type { APIRoute } from 'astro';

/** "Is the process up?" Railway and docker compose use this as the health check. */
export const GET: APIRoute = () => new Response('ok', { headers: { 'cache-control': 'no-store' } });
