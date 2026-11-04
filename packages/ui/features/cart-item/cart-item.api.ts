// Browser-safe removal request to the site's same-origin route. Replaces the original demo removal simulation.
import type { CartItemRemoveReply } from './cart-item.types.ts';

export async function requestRemoveCartItem(itemId: string, endpoint = '/api/cart/remove', fetcher: typeof fetch = fetch): Promise<CartItemRemoveReply> {
  const response = await fetcher(endpoint, {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ itemId }),
  });
  // Validated by removeCartItem; a broken body throws and is reported as uncertain there.
  return (await response.json()) as CartItemRemoveReply;
}
