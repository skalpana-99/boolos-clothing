import type { CartLine, Order, Product, ProductVariant } from '@surge/ports';

/*
 * Google Analytics 4 ecommerce events, sent from the shopper's browser straight to Google (not through the ERP).
 * Off unless GA_MEASUREMENT_ID is set. Never on pages with dev tags on. Addresses are sent without their query
 * string, so order link tokens and search words never reach Google; no names, emails or phone numbers are sent.
 * Money is sent in whole currency units (GA4 expects decimals), from our minor units.
 */

export const gaId = (): string | null => {
  const id = (process.env.GA_MEASUREMENT_ID ?? '').trim();
  return /^G-[A-Z0-9]{4,20}$/.test(id) ? id : null;
};

const units = (minor: number) => Math.round(minor) / 100;

/** A GA4 item from a product (and the chosen variant, when there is one). */
export function gaItem(p: Product, opts: { variant?: ProductVariant | null; quantity?: number; listName?: string; index?: number; dealId?: string | null } = {}) {
  const v = opts.variant ?? null;
  const price = v?.priceMinor ?? p.priceMinor;
  const compareAt = v ? v.compareAtMinor : p.compareAtMinor;
  return {
    item_id: p.handle,
    item_name: p.title,
    ...(p.vendor ? { item_brand: p.vendor } : {}),
    ...(p.productType ? { item_category: p.productType } : {}),
    ...(v ? { item_variant: Object.values(v.options).join(' / ') } : {}),
    ...(opts.listName ? { item_list_name: opts.listName } : {}),
    ...(opts.index !== undefined ? { index: opts.index } : {}),
    ...(opts.dealId ? { promotion_id: opts.dealId } : {}),
    price: units(price),
    ...(compareAt && compareAt > price ? { discount: units(compareAt - price) } : {}),
    quantity: opts.quantity ?? 1,
  };
}

/** A GA4 item from a cart line. */
export const gaCartItem = (l: CartLine) => ({
  item_id: l.handle,
  item_name: l.title,
  ...(l.vendor ? { item_brand: l.vendor } : {}),
  ...(l.options?.length ? { item_variant: l.options.map((o) => o.value).join(' / ') } : {}),
  price: units(l.unitMinor),
  quantity: l.qty,
});

/** Order lines name the sellable uid; this maps it back to the product handle, name, brand and option label. */
export type GaLookup = Map<string, { id: string; name: string; brand?: string | null; variant?: string }>;

/** Build the lookup from the catalogue (every product and variant uid). */
export function gaLookup(products: Product[]): GaLookup {
  const m: GaLookup = new Map();
  for (const p of products) {
    m.set(p.uid, { id: p.handle, name: p.title, brand: p.vendor });
    for (const v of p.variants ?? []) m.set(v.uid, { id: p.handle, name: p.title, brand: p.vendor, variant: Object.values(v.options).join(' / ') });
  }
  return m;
}

/** The purchase event for a confirmed order (sent once per order; the page script remembers it). */
export const gaPurchase = (o: Order, lookup: GaLookup = new Map()) => ({
  transaction_id: o.number,
  currency: o.currency,
  value: units(o.totalMinor),
  ...(o.deliveryMinor !== undefined ? { shipping: units(o.deliveryMinor) } : {}),
  ...(o.discountMinor ? { discount: units(o.discountMinor) } : {}),
  items: o.lines.map((l) => {
    const k = lookup.get(l.uid);
    return {
      item_id: k?.id ?? l.uid,
      item_name: k?.name ?? l.title,
      ...(k?.brand ? { item_brand: k.brand } : {}),
      ...(k?.variant ? { item_variant: k.variant } : {}),
      price: units(Math.round(l.lineMinor / Math.max(l.qty, 1))),
      quantity: l.qty,
    };
  }),
});

export const gaValue = units;
