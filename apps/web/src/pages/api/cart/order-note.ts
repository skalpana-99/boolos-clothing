import type { APIRoute } from 'astro';
import { saveNoteRoute } from '@surge/ui/features/order-note/order-note.server.ts';
import { shopper } from '../../../lib/session.ts';

/**
 * Save the order note from OrderNote (JSON, same-origin only), through the ports layer. Our ports contract has no order
 * note yet, so this answers "not supported" until it does; it never pretends to save.
 */
export const POST: APIRoute = async ({ request, cookies }) => {
  // The ports layer has no getOrderNote/setOrderNote yet: pass shop() here once it does.
  const result = await saveNoteRoute(request, {}, shopper(cookies));
  return new Response(JSON.stringify(result.body), { status: result.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
};
