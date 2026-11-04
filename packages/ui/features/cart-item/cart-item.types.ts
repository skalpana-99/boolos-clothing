// From the SC-component library (src/features/cart-item, ed69d92), wired to our ports layer.
// Changed: the input is a ports basket line (`CartItemSource`); money uses the site's format function; no demo removal
// mode: removal always goes to the site's same-origin route (or a handler the drawer supplies); `devTag` prop added.

export interface CartItemOption {
  name: string;
  value: string;
}

/** What a basket line needs. The ports layer's `CartLine` fits this shape (it has no options yet). */
export interface CartItemSource {
  lineId: string;
  title: string;
  qty: number;
  unitMinor: number;
  image: { url: string; alt: string } | null;
  options?: CartItemOption[];
}

export interface CartItemImage {
  src: string;
  alt: string;
  width: number;
  height: number;
}

export interface CartItemData {
  id: string;
  title: string;
  options: CartItemOption[];
  unitPrice: string;
  quantity: number;
  image?: CartItemImage;
}

export interface CartItemProps {
  item: CartItemData;
  /** The site's same-origin route for removing a line. */
  endpoint?: string;
  disabled?: boolean;
  /** Set when a parent (the cart drawer) wires removal itself. */
  managed?: boolean;
  /** Dev tags: the site's tagger; nothing is printed when it is absent. */
  devTag?: (component: string) => string;
}

// A handler confirms the specific item it removed. Its unknown response is validated.
export type CartItemRemoveHandler = (itemId: string) => Promise<unknown>;

export type CartItemRemoveReply =
  | { ok: true; itemId: string; itemCount?: number }
  | { ok: false; message: string; uncertain?: boolean };

export type CartItemRemovalResult =
  | { state: 'removed'; itemId: string; itemCount?: number }
  | { state: 'error' | 'uncertain'; message: string };

export interface CartItemRemovedDetail {
  itemId: string;
  itemCount?: number;
}

/** What the server route needs from the ports layer. */
export interface CartItemPorts {
  removeFromCart(ctx: { sessionId: string }, lineId: string): Promise<{ itemCount: number; lines: { lineId: string }[] }>;
}
