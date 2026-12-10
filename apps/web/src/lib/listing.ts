import type { BrowseQuery, Deal, Product } from '@surge/ports';

/*
 * Listing pages: the address bar is the single source of truth for filters and sort, so every listing
 * can be shared, bookmarked and rendered on the server. Params: size, colour, brand, gender, category
 * (comma separated), price (min-max in LKR, open max allowed), discount (percent), sale=1, sort.
 */

export type Sort = NonNullable<BrowseQuery['sort']>;
const SORTS: Sort[] = ['newest', 'price-asc', 'price-desc', 'discount'];

const list = (u: URL, name: string) => (u.searchParams.get(name) ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export interface ListingState {
  size: string[];
  colour: string[];
  brand: string[];
  gender: string[];
  category: string[];
  price: string;
  discount: string;
  sale: boolean;
  /** Hide sold-out products. */
  inStock: boolean;
  sort: Sort;
}

export function readListing(u: URL, defaultSort: Sort = 'newest'): ListingState {
  const sort = u.searchParams.get('sort') as Sort;
  return {
    size: list(u, 'size'),
    colour: list(u, 'colour'),
    brand: list(u, 'brand'),
    gender: list(u, 'gender'),
    category: list(u, 'category'),
    price: u.searchParams.get('price') ?? '',
    discount: u.searchParams.get('discount') ?? '',
    sale: u.searchParams.get('sale') === '1',
    inStock: u.searchParams.get('instock') === '1',
    sort: SORTS.includes(sort) ? sort : defaultSort,
  };
}

/** Prices in the address bar are whole LKR; the ports work in minor units. A broken band matches nothing. */
export function toQuery(s: ListingState, base: BrowseQuery = {}): BrowseQuery {
  const q: BrowseQuery = { ...base, size: s.size, colour: s.colour, vendor: s.brand, tags: s.gender, productType: s.category, onSale: s.sale, inStock: s.inStock, sort: s.sort };
  if (s.price) {
    const m = /^(\d+)-(\d*)$/.exec(s.price);
    if (m) {
      q.minPriceMinor = Number(m[1]) * 100;
      if (m[2]) q.maxPriceMinor = Number(m[2]) * 100 + 99;
    } else {
      q.maxPriceMinor = -1;
    }
  }
  if (s.discount) q.minDiscountPercent = Number(s.discount) || 101;
  return q;
}

/** The address for a listing state; empty values and the default sort are left out. */
export function listingHref(path: string, s: Partial<ListingState>, defaultSort: Sort = 'newest', keep: Record<string, string> = {}): string {
  const p = new URLSearchParams(keep);
  for (const k of ['size', 'colour', 'brand', 'gender', 'category'] as const) if (s[k]?.length) p.set(k, s[k]!.join(','));
  if (s.price) p.set('price', s.price);
  if (s.discount) p.set('discount', s.discount);
  if (s.sale) p.set('sale', '1');
  if (s.inStock) p.set('instock', '1');
  if (s.sort && s.sort !== defaultSort) p.set('sort', s.sort);
  const qs = p.toString().replace(/%2C/g, ',');
  return qs ? `${path}?${qs}` : path;
}

/** How many filter values are set (shown on the Filter button). */
export const activeCount = (s: ListingState) =>
  s.size.length + s.colour.length + s.brand.length + s.gender.length + (s.price ? 1 : 0) + (s.discount ? 1 : 0) + (s.sale ? 1 : 0) + (s.inStock ? 1 : 0);

// --------------------------------------------------------------------- product cards

/** Percent off, rounded, or 0. */
export const percentOff = (minor: number, compareAt: number | null | undefined) =>
  compareAt && compareAt > minor ? Math.round(((compareAt - minor) / compareAt) * 100) : 0;

/** Does the price change between variants? (The card then says "From".) */
export const hasPriceRange = (p: Product) => !!p.variants && new Set(p.variants.map((v) => v.priceMinor)).size > 1;

export const colourCount = (p: Product) => p.options?.find((o) => o.name === 'Colour')?.values.length ?? 0;

/** The deal a product belongs to, if one is running. */
export const dealFor = (p: Product, deals: Deal[]) => deals.find((d) => d.productUids.includes(p.uid)) ?? null;

/** Short deal label for badges: "Buy 2, LKR 1,999 each", or "Refresh Pack" for packs. */
export function dealLabel(d: Deal, money: (minor: number) => string): string {
  if (d.kind === 'bundle') {
    const firstTier = d.tiers?.slice().sort((a, b) => a.quantity - b.quantity)[0];
    if (firstTier) return `Buy ${firstTier.quantity}, ${money(firstTier.unitPriceMinor)} each`;
    if (d.quantity && d.priceMinor !== null) return `Buy ${d.quantity}, ${money(Math.round(d.priceMinor / d.quantity))} each`;
  }
  return 'Refresh Pack';
}
