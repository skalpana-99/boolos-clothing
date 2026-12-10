import type { AstroCookies } from 'astro';
import type { CmsPage } from './blocks.ts';
import { checkContact, checkTrack, type FormState } from './page-forms.ts';
import { shop } from './shop.ts';
import { shopper } from './session.ts';
import { messageFor, reasonOf } from './messages.ts';

export async function submitPageForm(page: CmsPage, request: Request, cookies: AstroCookies) {
  let form: FormState | undefined;
  if (request.method === 'POST') {
    const data = await request.formData().catch(() => new FormData());
    const has = (c: string) => page.blocks.some((b) => b.__component === c);
    if (data.get('form') === 'contact' && has('blocks.contact-form')) form = checkContact(data);
    if (data.get('form') === 'track' && has('blocks.track-order-form')) {
      form = checkTrack(data);
      if (Object.keys(form.errors).length === 0) {
        try {
          const { order, accessToken } = await shop().trackOrder(shopper(cookies), { number: form.values.number!, mobile: form.values.mobile! });
          return { form, location: `/orders/${order.orderId}?t=${encodeURIComponent(accessToken)}` };
        } catch (err) {
          const reason = reasonOf(err);
          if (reason === 'not_found' || reason === 'invalid_input') form.notFound = true;
          else form.problem = reason === 'too_many_tries' ? 'Too many order lookups. Please try again in an hour, or WhatsApp us.' : messageFor(reason);
        }
      }
    }
  }
  return { form };
}
