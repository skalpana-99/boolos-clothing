import type { ProductCardData, ProductCardSource, StockBand } from './products.types.ts';

/*
 * Product cards (from the SC-component library, merged with ours). Prices come from the ports layer in minor units; the
 * page supplies `format` (the site's money format from site.config.json), so no currency is known here.
 */

/** Stock bands shoppers see. In stock needs no label. */
export const STOCK_LABELS: Record<StockBand, string | undefined> = {
  in_stock: undefined,
  low: 'Only a few left',
  out: 'Sold out',
  preorder: 'Pre-order',
};

const isMinor = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

export function toProductCard(product: ProductCardSource, format: (minor: number) => string, image = { width: 600, height: 600 }): ProductCardData {
  if (!product.uid?.trim() || !product.title?.trim()) throw new TypeError('A product card needs an id and a title.');
  // A missing or broken price is an error, never shown as zero.
  if (!isMinor(product.priceMinor)) throw new RangeError(`Invalid price for ${product.uid}.`);
  if (!Object.hasOwn(STOCK_LABELS, product.availability)) throw new TypeError(`Unknown stock band for ${product.uid}.`);
  const compare = product.compareAtMinor;
  const first = product.images[0];
  return {
    id: product.uid,
    title: product.title,
    href: product.handle ? `/products/${encodeURIComponent(product.handle)}` : undefined,
    summary: product.summary?.trim() || undefined,
    price: format(product.priceMinor),
    // Shown only when it is a valid amount above the current price.
    comparisonPrice: isMinor(compare) && compare > product.priceMinor ? format(compare) : undefined,
    stockBand: product.availability,
    stockLabel: STOCK_LABELS[product.availability],
    image: first?.url ? { src: first.url, alt: first.alt || product.title, ...image } : undefined,
  };
}

/** One call for a list: the page prepares every card once. */
export function prepareProductCards(products: ProductCardSource[], format: (minor: number) => string): ProductCardData[] {
  return products.map((p) => toProductCard(p, format));
}
