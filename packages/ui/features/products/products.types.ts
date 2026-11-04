// From the SC-component library (src/features/products, ed69d92), merged with our ProductCard.
// Changed: the input is the ports layer's product (its CatalogProduct and /catalog fetch are the ports adapters' job);
// the card keeps our link, summary and all stock bands; `devTag` prop added.

export type StockBand = 'in_stock' | 'low' | 'out' | 'preorder';

/** What the card needs from a product. The ports layer's `Product` fits this shape. */
export interface ProductCardSource {
  uid: string;
  handle: string;
  title: string;
  summary?: string;
  priceMinor: number;
  compareAtMinor: number | null;
  availability: StockBand;
  images: { url: string; alt: string }[];
}

export interface ProductImage {
  src: string;
  alt: string;
  width: number;
  height: number;
}

export interface ProductCardData {
  id: string;
  title: string;
  /** Where the card links to (the product page). No link when absent. */
  href?: string;
  summary?: string;
  price: string;
  comparisonPrice?: string;
  stockBand: StockBand;
  stockLabel?: string;
  image?: ProductImage;
}

export interface ProductCardProps {
  product: ProductCardData;
  headingLevel?: 'h2' | 'h3';
  /** Dev tags: the site's tagger; nothing is printed when it is absent. */
  devTag?: (component: string) => string;
}
