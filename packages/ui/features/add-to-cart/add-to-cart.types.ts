// From the SC-component library (src/features/add-to-cart, ed69d92), wired to our ports layer.
// Changed: a line names the product by `handle` (what ports addToCart takes) instead of `storefront_uid`; no demo/live
// mode or demo route (the site's ports adapter decides: mock in demo, connector on staging and live); replies carry
// the basket's item count; `devTag` prop added.

export interface CartLine {
  handle: string;
  qty: number;
  /** For sites with product options. Our ports layer has none yet, so the site's route refuses it. */
  variant?: string;
}

export interface AddedCartLine extends CartLine {
  line_id: string;
}

export interface CartSuccess {
  ok: true;
  cart_id: string;
  /** Items in the basket after the add (for a basket count). */
  item_count: number;
  lines: AddedCartLine[];
}

export interface CartFailure {
  ok: false;
  reason: string;
  uncertain: boolean;
}

export type CartReply = CartSuccess | CartFailure;

export interface CartOutcome {
  state: 'success' | 'error' | 'uncertain';
  message: string;
}

export interface CartRouteResult {
  status: number;
  body: CartReply;
}

/** What the server handler needs from the ports layer (the site passes its real ports in). */
export interface AddToCartPorts {
  addToCart(ctx: { sessionId: string }, input: { handle: string; qty: number }): Promise<{
    id: string;
    itemCount: number;
    lines: { lineId: string; handle: string; qty: number }[];
  }>;
}

/** Detail of the bubbling `cartadded` event. */
export interface CartAddedDetail {
  line: CartLine;
  itemCount: number;
}

export interface AddToCartButtonProps {
  id: string;
  /** The form that holds the selection (`handle`, `qty`, optional `variant`). */
  formId: string;
  requiresVariant?: boolean;
  disabled?: boolean;
  /** The site's same-origin route for adding lines. */
  endpoint?: string;
  /** Dev tags: the site's tagger; nothing is printed when it is absent. */
  devTag?: (component: string) => string;
}
