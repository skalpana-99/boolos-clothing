// From the SC-component library (src/features/related-products, ed69d92). Changed: `devTag` prop added.
import type { ProductCardData } from '../products/products.types.ts';

// Caller-supplied relationships, separate from the commerce response schema.
export interface RelatedProductsSelection {
  productIds: string[];
  currentProductId?: string;
}

export interface RelatedProductsData {
  products: ProductCardData[];
}

export interface RelatedProductsProps {
  id: string;
  data: RelatedProductsData;
  heading?: string;
  /** Dev tags: the site's tagger; nothing is printed when it is absent. */
  devTag?: (component: string) => string;
}
