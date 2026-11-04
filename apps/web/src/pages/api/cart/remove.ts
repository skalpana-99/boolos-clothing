import type { APIRoute } from 'astro';
import { removeLineRoute } from '@surge/ui/features/cart-item/cart-item.server.ts';
import { shop } from '../../../lib/shop.ts';
import { shopper } from '../../../lib/session.ts';

/** Remove one basket line from CartItem (JSON, same-origin only), through the ports layer. */
export const POST: APIRoute = async ({ request, cookies }) => {
  const result = await removeLineRoute(request, shop(), shopper(cookies));
  return new Response(JSON.stringify(result.body), { status: result.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
};
