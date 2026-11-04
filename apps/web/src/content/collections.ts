/*
 * Sample listing copy (titles, intros, deal strips) from the approved design. Moves to Strapi in the CMS step.
 * Which products are in a collection, their prices and the deals themselves come from the ERP side.
 */

export interface CollectionCopy {
  title: string;
  intro?: string;
  metaTitle?: string;
  description?: string;
  /** Breadcrumb trail between Home and this page. */
  trail?: { label: string; href: string }[];
  /** The deal shown as a strip above the grid. */
  dealId?: string;
  defaultSort?: 'newest' | 'price-asc' | 'price-desc' | 'discount';
  /** Extra filters for this listing (the sale shows brand, men/women and discount). */
  wideFilters?: boolean;
}

const deals = [{ label: 'Innerwear Deals', href: '/pages/innerwear-deals' }];

export const collectionCopy: Record<string, CollectionCopy> = {
  all: { title: 'All innerwear', intro: 'Underwear, vests and socks. Every piece here is part of an Innerwear Deal.', description: 'Underwear, vests and socks, all part of our Innerwear Deals.', trail: deals },
  underwear: { title: 'Underwear', intro: 'Trunks and briefs, including XYXX.', trail: deals, dealId: 'underwear-2-for' },
  vests: { title: 'Vests', intro: 'Our own CO vests. Breathable cotton, cut for Colombo heat.', trail: deals, dealId: 'vests-2-for' },
  socks: { title: 'Socks', intro: 'CO socks for every day, office and sport.', trail: deals, dealId: 'socks-2-for' },
  sale: {
    title: 'Sale',
    metaTitle: 'Sale · Up to 50% off',
    description: 'Genuine stock from the brands we carry, at up to 50% off while our Colombo 3 store changes to focus on innerwear.',
    defaultSort: 'discount',
    wideFilters: true,
  },
};

export const saleIntro = {
  label: 'About the sale',
  lines: ['Clearing genuine stock from the brands we carry, as our Colombo 3 store moves to focus on innerwear.', 'Up to 50% off · {count} styles left'],
};

/** Names for product types in the sale's category tabs, in tab order. */
export const productTypeNames: Record<string, string> = { underwear: 'Underwear', vests: 'Vests', socks: 'Socks', tops: 'Tops', bottoms: 'Bottoms' };

export const listingText = {
  dealEyebrow: 'Innerwear Deal',
  dealCta: 'See all deals',
  filter: 'Filter',
  sortLabel: 'Sort',
  sorts: { newest: 'Newest', 'price-asc': 'Price: low to high', 'price-desc': 'Price: high to low', discount: 'Biggest discount' },
  priceBands: [
    { value: '0-999', label: 'Under LKR 1,000' },
    { value: '1000-2499', label: 'LKR 1,000 – 2,499' },
    { value: '2500-4999', label: 'LKR 2,500 – 4,999' },
    { value: '5000-', label: 'LKR 5,000 and over' },
  ],
  discounts: [
    { value: '30', label: '30% off or more' },
    { value: '40', label: '40% off or more' },
    { value: '50', label: '50% off or more' },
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
