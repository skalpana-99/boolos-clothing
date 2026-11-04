// From the SC-component library (src/features/cart-drawer, ed69d92), wired to our ports layer.
// Changed: the drawer shows the ports cart (lines, item count, subtotal worked out on the server) instead of a Dose quote
// (net, tax, total); no demo request state, the server's cart is the source of truth; `devTag` prop added.
import type { CartItemData, CartItemSource } from '../cart-item/cart-item.types.ts';

/** What the drawer needs from a basket. The ports layer's `Cart` fits this shape. */
export interface CartDrawerSource {
  lines: CartItemSource[];
  itemCount: number;
  subtotalMinor: number;
}

export interface CartDrawerData {
  items: CartItemData[];
  itemCount: number;
  /** From the server's cart, never added up in the browser. Delivery is worked out at checkout. */
  totals: { subtotal: string } | null;
  checkoutHref?: string;
}

export interface CartDrawerProps {
  id: string;
  initialView: CartDrawerData;
  /** The site's same-origin routes. */
  viewEndpoint?: string;
  removeEndpoint?: string;
  /** Show the drawer's own floating Basket button (a site header can open it instead with data-open-cart). */
  floatingButton?: boolean;
  /** Dev tags: the site's tagger; nothing is printed when it is absent. */
  devTag?: (component: string) => string;
}

export interface CartDrawerPanelProps {
  view: CartDrawerData;
  devTag?: (component: string) => string;
}

export interface CartDrawerResponse {
  element: HTMLElement;
  itemCount: number;
}
