import type { BrowseQuery, Facets, ProductOptionValue } from '../contract.ts';
import type { CatalogueItem } from './backend.ts';

/*
 * Search, filter and sort a catalogue (server side, on ERP data). Pure functions so both adapters
 * and the tests share one behaviour.
 */

const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Whole-word search on name, brand and product type. Every query word must match. */
export function matchesSearch(p: CatalogueItem, q: string, alsoName?: string): boolean {
  const wanted = words(q);
  if (!wanted.length) return true;
  const have = new Set([...words(p.title), ...words(alsoName ?? ''), ...words(p.vendor ?? ''), ...words(p.productType ?? '')]);
  return wanted.every((w) => have.has(w) || have.has(w.replace(/s$/, '')) || have.has(`${w}s`));
}

/** Percent off, from the compare-at price (0 when not reduced). */
export const discountPercent = (p: Pick<CatalogueItem, 'priceMinor' | 'compareAtMinor'>) =>
  p.compareAtMinor && p.compareAtMinor > p.priceMinor ? Math.round(((p.compareAtMinor - p.priceMinor) / p.compareAtMinor) * 100) : 0;

/** Values of one option on the variants a shopper can buy. */
function sellableValues(p: CatalogueItem, option: string): string[] {
  return (p.variants ?? []).filter((v) => v.purchasable && v.availability !== 'out' && v.options[option] !== undefined).map((v) => v.options[option]);
}

const anyOf = (wanted: string[] | undefined, have: string[]) => !wanted?.length || wanted.some((w) => have.includes(w));

export function applyFilters(list: CatalogueItem[], q: BrowseQuery): CatalogueItem[] {
  return list.filter((p) =>
    anyOf(q.size, sellableValues(p, 'Size')) &&
    anyOf(q.colour, sellableValues(p, 'Colour')) &&
    anyOf(q.vendor, p.vendor ? [p.vendor] : []) &&
    anyOf(q.productType, p.productType ? [p.productType] : []) &&
    anyOf(q.tags, p.tags ?? []) &&
    (q.minPriceMinor === undefined || p.priceMinor >= q.minPriceMinor) &&
    (q.maxPriceMinor === undefined || p.priceMinor <= q.maxPriceMinor) &&
    (!q.onSale || discountPercent(p) > 0) &&
    (!q.inStock || (p.purchasable && p.availability !== 'out')) &&
    (!q.minDiscountPercent || discountPercent(p) >= q.minDiscountPercent),
  );
}

/** Sold-out products always last; otherwise by the chosen order, keeping catalogue order for ties. */
export function sortProducts(list: CatalogueItem[], sort: BrowseQuery['sort'] = 'newest'): CatalogueItem[] {
  const soldOut = (p: CatalogueItem) => (p.availability === 'out' || !p.purchasable ? 1 : 0);
  const by: Record<NonNullable<BrowseQuery['sort']>, (a: CatalogueItem, b: CatalogueItem) => number> = {
    newest: (a, b) => (b.listedAt ?? '').localeCompare(a.listedAt ?? ''),
    'price-asc': (a, b) => a.priceMinor - b.priceMinor,
    'price-desc': (a, b) => b.priceMinor - a.priceMinor,
    discount: (a, b) => discountPercent(b) - discountPercent(a),
  };
  const cmp = by[sort] ?? by.newest;
  return list
    .map((p, i) => ({ p, i }))
    .sort((x, y) => soldOut(x.p) - soldOut(y.p) || cmp(x.p, y.p) || x.i - y.i)
    .map((x) => x.p);
}

/** Filter values from the products a listing starts with (before filters), in a stable order. */
export function facetsOf(list: CatalogueItem[]): Facets {
  const sizes: string[] = [];
  const colours = new Map<string, ProductOptionValue>();
  const vendors = new Set<string>();
  const types = new Map<string, number>();
  const tags = new Set<string>();
  for (const p of list) {
    for (const o of p.options ?? []) {
      if (o.name === 'Size') for (const v of o.values) if (!sizes.includes(v.value)) sizes.push(v.value);
      if (o.name === 'Colour') for (const v of o.values) if (!colours.has(v.value)) colours.set(v.value, v);
    }
    if (p.vendor) vendors.add(p.vendor);
    if (p.productType) types.set(p.productType, (types.get(p.productType) ?? 0) + 1);
    for (const t of p.tags ?? []) tags.add(t);
  }
  return {
    sizes: sortSizes(sizes),
    colours: [...colours.values()].sort((a, b) => a.value.localeCompare(b.value)),
    vendors: [...vendors].sort((a, b) => a.localeCompare(b)),
    productTypes: [...types].map(([value, count]) => ({ value, count })),
    tags: [...tags].sort(),
  };
}

const LETTER_SIZES = ['XXS', 'XS', 'S', 'S/M', 'M', 'L', 'L/XL', 'XL', 'XXL', 'XXXL'];

/** Letter sizes in wearing order, then numbers, then anything else. */
export function sortSizes(sizes: string[]): string[] {
  const rank = (s: string) => {
    const i = LETTER_SIZES.indexOf(s.toUpperCase());
    if (i >= 0) return [0, i];
    const n = Number(s);
    return Number.isFinite(n) ? [1, n] : [2, 0];
  };
  return [...sizes].sort((a, b) => {
    const [ga, va] = rank(a);
    const [gb, vb] = rank(b);
    return ga - gb || va - vb || a.localeCompare(b);
  });
}
