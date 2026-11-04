import type { APIRoute } from 'astro';
import { sameOrigin } from '@surge/ui/features/add-to-cart/add-to-cart.server.ts';
import { shop } from '../../../lib/shop.ts';
import { shopper } from '../../../lib/session.ts';
import { reasonOf } from '../../../lib/messages.ts';

/*
 * Sign out (the button on /account). Same-origin form POST only. The session cookie stays (it also holds the basket);
 * the ports just forget which customer it belongs to. Answers with a redirect to the sign-in page.
 */
export const POST: APIRoute = async ({ request, cookies }) => {
  if (!sameOrigin(request)) return new Response('Refused', { status: 403 });
  try {
    await shop().signOut(shopper(cookies));
  } catch (err) {
    reasonOf(err); // logs an unexpected error; the shopper still lands on the sign-in page
  }
  return new Response(null, { status: 303, headers: { location: '/account/login' } });
};
