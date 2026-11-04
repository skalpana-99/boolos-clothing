import type { APIRoute } from 'astro';
import { acceptDevLink } from '../lib/dev-tags.ts';

/** Opened from the dashboard's "Open with dev tags" link. Turns tags on for this browser, then goes to the home page. */
export const GET: APIRoute = ({ url, cookies }) => {
  if (!acceptDevLink(url, cookies)) return new Response('This dev link is not valid or has run out.', { status: 403 });
  return new Response(null, { status: 303, headers: { location: '/', 'cache-control': 'no-store' } });
};
