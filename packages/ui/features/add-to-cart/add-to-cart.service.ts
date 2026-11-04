// From the SC-component library (add-to-cart.service.ts). Changed: lines name the product by handle; quantity is capped
// at 99 (the ports layer's per-line limit); messages added for our ports reasons; its demo catalogue helper is dropped.
import { HANDLE, isRecord, requestAddToCart } from './add-to-cart.api.ts';
import type { CartLine, CartOutcome } from './add-to-cart.types.ts';

export const MAX_QTY = 99;

export function validateCartLine(value: unknown): CartLine {
  if (!isRecord(value) || typeof value.handle !== 'string' || !HANDLE.test(value.handle)) {
    throw new TypeError('Select a valid product before adding it to your cart.');
  }
  if (typeof value.qty !== 'number' || !Number.isSafeInteger(value.qty) || value.qty < 1 || value.qty > MAX_QTY) {
    throw new TypeError('Choose a positive whole quantity.');
  }
  if (value.variant !== undefined && (typeof value.variant !== 'string' || !value.variant.trim())) {
    throw new TypeError('Choose a valid product option.');
  }
  return {
    handle: value.handle, qty: value.qty,
    ...(typeof value.variant === 'string' ? { variant: value.variant.trim() } : {}),
  };
}

export function selectionFromForm(data: FormData, requiresVariant: boolean): CartLine {
  const qty = data.get('qty');
  const variant = data.get('variant');
  if (requiresVariant && (typeof variant !== 'string' || !variant.trim())) {
    throw new TypeError('Choose a product option before adding it to your cart.');
  }
  return validateCartLine({
    handle: data.get('handle'),
    qty: typeof qty === 'string' && /^\d+$/.test(qty) ? Number(qty) : NaN,
    ...(typeof variant === 'string' && variant.trim() ? { variant } : {}),
  });
}

const MESSAGES: Record<string, string> = {
  cart_busy: 'Another item is being added. Wait for it to finish, then try again.',
  variant_required: 'Choose a product option before adding it to your cart.',
  variant_unavailable: 'That option is no longer available. Choose another option.',
  variant_not_priced: 'That option cannot be bought online right now.',
  variant_not_expected: 'This product does not accept a variant selection.',
  cart_already_ordered: 'This cart has already been checked out. This item was not added.',
  cart_session_invalid: 'Your cart session is no longer valid. Start a new cart before trying again.',
  unavailable: 'The cart service could not be reached. Please try again shortly.',
  invalid_selection: 'Check the selected product, option and quantity.',
  // Our ports layer's reasons.
  not_found: 'That product is no longer available.',
  not_purchasable: 'This product cannot be bought online right now.',
  out_of_stock: 'Sorry, this product is sold out.',
  cart_full: 'Your basket is full. Remove something before adding more.',
};

export async function addSelectedToCart(line: CartLine, endpoint?: string, submit = requestAddToCart): Promise<CartOutcome & { itemCount?: number }> {
  const selected = validateCartLine(line);
  const reply = await submit(selected, endpoint);
  if (reply.ok) return { state: 'success', itemCount: reply.item_count, message: `${selected.qty} ${selected.qty === 1 ? 'item' : 'items'} added to your cart.` };
  if (reply.uncertain) return {
    state: 'uncertain', message: 'We couldn’t confirm whether this was added. Check your cart before adding again.',
  };
  return { state: 'error', message: Object.hasOwn(MESSAGES, reply.reason) ? MESSAGES[reply.reason]! : 'This item could not be added to your cart. Please try again.' };
}
