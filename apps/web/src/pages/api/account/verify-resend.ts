import type { APIRoute } from 'astro';
import { sameOrigin } from '@surge/ui/features/add-to-cart/add-to-cart.server.ts';
import { shop } from '../../../lib/shop.ts';
import { shopper } from '../../../lib/session.ts';
import { reasonOf } from '../../../lib/messages.ts';
import { verifyBack } from '../../../lib/account.ts';

/*
 * "Send the link again" (DN-15): email the signed-in customer a new link to confirm their email. Same-origin form POST
 * only. Answers with a redirect back to the page it came from (/account, /account/profile or /checkout) carrying a
 * status code, never free text: ?verify=sent, ?verify=limit (3 an hour) or ?verify=done (already confirmed).
 * Signed out: the sign-in page. The link itself is only ever in the email (the mock shows it to its owner, see
 * lib/account.ts devVerifyLink).
 */
export const POST: APIRoute = async (context) => {
  const { request, cookies } = context;
  if (!sameOrigin(request)) return new Response('Refused', { status: 403 });
  const f = await request.formData().catch(() => new FormData());
  const back = verifyBack(f.get('back'));
  const go = (status: string) => new Response(null, { status: 303, headers: { location: `${back}?verify=${status}` } });
  try {
    const res = await shop().resendVerification(shopper(cookies, { request, clientAddress: () => context.clientAddress }));
    return go(res.status === 'sent' ? 'sent' : 'done');
  } catch (err) {
    const reason = reasonOf(err);
    if (reason === 'forbidden') return new Response(null, { status: 303, headers: { location: '/account/login' } });
    return go(reason === 'too_many_tries' ? 'limit' : 'failed');
  }
};
