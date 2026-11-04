/*
 * Listing copy (titles, intros, filters) for Boolos. Moves to Strapi in the CMS step.
 * Which products are in a collection, their prices and options come from the ERP / Ports side.
 */

export interface CollectionCopy {
  title: string;
  intro?: string;
  metaTitle?: string;
  description?: string;
  trail?: { label: string; href: string }[];
  dealId?: string;
  defaultSort?: 'newest' | 'price-asc' | 'price-desc' | 'discount';
  wideFilters?: boolean;
}

export const collectionCopy: Record<string, CollectionCopy> = {
  all: { title: 'Shop', intro: 'Every piece from Drop 01.', description: 'Every piece from Drop 01.' },
  women: { title: 'Women', intro: 'Layers, rib and wide legs.', description: 'Women collection.' },
  men: { title: 'Men', intro: 'Oversized tees and relaxed fits.', description: 'Men collection.' },
  tops: { title: 'Tops', intro: 'Camis and tanks in stretch rib.' },
  't-shirts': { title: 'T-shirts', intro: 'Heavyweight cotton, oversized cut.' },
  bottoms: { title: 'Bottoms', intro: 'Wide-leg pants for every day.' },
  accessories: { title: 'Accessories', intro: 'Bottles, wraps, mats and slides for training days.' },
  sale: {
    title: 'Sale',
    metaTitle: 'Sale · Launch Offers',
    intro: 'Launch prices on selected styles in Drop 01.',
    description: 'Launch prices on selected styles. While stock lasts.',
    defaultSort: 'discount',
    wideFilters: true,
  },
};

export const saleIntro = {
  label: 'About the sale',
  lines: ['Launch prices on selected styles in Drop 01.', 'Up to 15% off · {count} styles on sale'],
};

export const productTypeNames: Record<string, string> = {
  't-shirts': 'T-shirts',
  tops: 'Tops',
  bottoms: 'Bottoms',
  accessories: 'Accessories',
};

export const listingText = {
  dealEyebrow: 'Launch Offer',
  dealCta: 'Shop the edit',
  filter: 'Filter',
  sortLabel: 'Sort',
  sorts: { newest: 'Newest', 'price-asc': 'Price: low to high', 'price-desc': 'Price: high to low', discount: 'Biggest discount' },
  priceBands: [
    { value: '0-2499', label: 'Under Rs 2,500' },
    { value: '2500-3500', label: 'Rs 2,500 – 3,500' },
    { value: '3501-', label: 'Over Rs 3,500' },
  ],
  discounts: [
    { value: '10', label: '10% off or more' },
    { value: '15', label: '15% off or more' },
  ],
  genders: [
    { value: 'men', label: 'Men' },
    { value: 'women', label: 'Women' },
  ],
  reducedOnly: 'Reduced only',
  availability: 'Availability',
  inStockOnly: 'In stock only',
  inStockChip: 'In stock',
  clearAll: 'Clear all',
  showResults: 'Show results',
  empty: { heading: 'Nothing matches those filters.', body: 'Try removing a filter, or browse everything in this section.', cta: 'Clear filters' },
  products: (n: number) => `${n} ${n === 1 ? 'product' : 'products'}`,
};
