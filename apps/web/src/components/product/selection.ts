/*
 * The product page's choice logic, shared by the server (first paint) and the browser (when the shopper picks).
 * Pure functions, no DOM. Stock is a BAND only (in stock / low / sold out): shoppers never see a number.
 */
export type Band = 'in_stock' | 'low' | 'out' | 'preorder';

/** One variant as the page needs it. `m` is the formatted price, `k` the key of its price block. */
export interface PageVariant {
  u: string;
  o: Record<string, string>;
  m: string;
  k: string;
  a: Band;
  b: boolean;
  /** The SKU: the variant's own link is /products/<handle>?variant=<s>. */
  s: string;
}

export type Selection = Record<string, string>;

/** The choices a ?variant=<sku> link asks for: the defaults with that variant's options on top; an unknown sku keeps the defaults. */
export function selectionFor(vs: PageVariant[], sku: string | null | undefined, defaults: Selection): Selection {
  const v = sku ? vs.find((x) => x.s === sku) : undefined;
  return v ? { ...defaults, ...v.o } : defaults;
}

/** The page address for the current choice: ?variant=<sku> when one variant is chosen, without it otherwise. */
export function urlFor(href: string, one: PageVariant | null): string {
  const url = new URL(href);
  if (one) url.searchParams.set('variant', one.s);
  else url.searchParams.delete('variant');
  return url.toString();
}

export const sellable = (v: PageVariant) => v.b && v.a !== 'out';

/** Variants that agree with every chosen value (empty choices are ignored). */
export const matching = (vs: PageVariant[], sel: Selection) =>
  vs.filter((v) => Object.entries(sel).every(([k, val]) => !val || v.o[k] === val));

/** Is there anything to buy if `name` were set to `value` (other choices kept)? */
export const available = (vs: PageVariant[], sel: Selection, name: string, value: string) =>
  matching(vs, { ...sel, [name]: value }).some(sellable);

/** The one variant the choices point at, or null while choices are missing. */
export function resolve(vs: PageVariant[], sel: Selection, names: string[]): PageVariant | null {
  if (names.some((n) => !sel[n])) return null;
  const m = matching(vs, sel);
  return m.length === 1 ? m[0]! : null;
}

export interface StockView {
  state: 'ok' | 'low' | 'out';
  text: string;
  note: string;
}

/** The status line for the current choices. `sizeName` is the option that gets the "in this size" wording. */
export function stockView(vs: PageVariant[], sel: Selection, sizeName: string | null): StockView {
  const m = matching(vs, sel);
  const sizeChosen = !!sizeName && !!sel[sizeName];
  const some = m.filter(sellable);
  if (!some.length) return { state: 'out', text: 'Sold out', note: sizeChosen ? 'in this size' : '' };
  if (some.some((v) => v.a !== 'low')) {
    return { state: 'ok', text: 'In stock', note: sizeChosen ? '· ready to ship' : some.length < m.length ? '· some sizes sold out' : '' };
  }
  return { state: 'low', text: 'Low stock', note: sizeChosen ? 'in this size' : 'in this colour' };
}
