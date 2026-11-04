// From the SC-component library (cart-item.service.ts). Changed: built from a ports basket line with the site's money
// format (no Intl currency); photos come from the line (its separate media map is dropped).
import type { CartItemData, CartItemRemovalResult, CartItemRemoveHandler, CartItemSource } from './cart-item.types.ts';

export function toCartItem(line: CartItemSource, format: (minor: number) => string): CartItemData {
  if (typeof line.lineId !== 'string' || !line.lineId.trim() || typeof line.title !== 'string' || !line.title.trim()) {
    throw new TypeError('A basket line needs an id and a title.');
  }
  if (!Number.isSafeInteger(line.qty) || line.qty < 1) throw new RangeError('A basket line needs a positive whole quantity.');
  if (!Number.isSafeInteger(line.unitMinor) || line.unitMinor < 0) throw new RangeError('A basket line needs a valid price.');
  return {
    id: line.lineId, title: line.title, quantity: line.qty,
    options: (line.options ?? []).map((o) => ({ name: o.name.trim(), value: o.value.trim() })).filter((o) => o.name && o.value),
    unitPrice: format(line.unitMinor),
    image: line.image?.url ? { src: line.image.url, alt: line.image.alt || line.title, width: 600, height: 600 } : undefined,
  };
}

export async function removeCartItem(itemId: string, remove: CartItemRemoveHandler): Promise<CartItemRemovalResult> {
  try {
    const reply = await remove(itemId);
    if (typeof reply === 'object' && reply !== null && 'ok' in reply) {
      if (reply.ok === true && 'itemId' in reply && reply.itemId === itemId) {
        const count = 'itemCount' in reply && Number.isSafeInteger(reply.itemCount) ? (reply.itemCount as number) : undefined;
        return { state: 'removed', itemId, itemCount: count };
      }
      if (reply.ok === false && 'message' in reply && typeof reply.message === 'string' && reply.message.trim()) {
        return {
          state: 'uncertain' in reply && reply.uncertain === true ? 'uncertain' : 'error',
          message: reply.message,
        };
      }
    }
  } catch {
    // A rejected promise does not prove that a remote removal failed.
  }
  return { state: 'uncertain', message: 'We couldn’t confirm removal. Check your cart before trying again.' };
}
