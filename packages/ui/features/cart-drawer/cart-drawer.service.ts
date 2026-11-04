// From the SC-component library (cart-drawer.service.ts). Changed: prepares the ports cart with the site's money format;
// its demo snapshot and Dose-quote mapping are dropped (the ports layer gives the cart).
import { toCartItem } from '../cart-item/cart-item.service.ts';
import type { CartDrawerData, CartDrawerSource } from './cart-drawer.types.ts';

export function checkoutLink(value?: string): string | undefined {
  if (!value) return undefined;
  if (/[\s\\\u0000-\u001f]/.test(value)) throw new TypeError('Invalid checkout URL.');
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  const url = new URL(value);
  if (url.protocol === 'https:' && !url.username && !url.password) return value;
  throw new TypeError('Checkout URL must be a site-relative path or HTTPS URL.');
}

export function prepareDrawer(cart: CartDrawerSource, format: (minor: number) => string, checkoutHref?: string): CartDrawerData {
  const items = cart.lines.map((l) => toCartItem(l, format));
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  if (!Number.isSafeInteger(count)) throw new TypeError('Invalid cart quantity total.');
  if (!Number.isSafeInteger(cart.subtotalMinor) || cart.subtotalMinor < 0) throw new RangeError('Invalid basket subtotal.');
  return {
    items, itemCount: count,
    totals: items.length > 0 ? { subtotal: format(cart.subtotalMinor) } : null,
    checkoutHref: items.length > 0 ? checkoutLink(checkoutHref) : undefined,
  };
}
