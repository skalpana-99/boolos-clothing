/*
 * Offers & Deals page copy. Moves to Strapi in the CMS step.
 * Each deal's headline, description, price and end date come from shop().getDeals(); only the page text and the
 * "Shop all" links live here.
 */
export const dealsPage = {
  title: 'Offers & Bundles · Boolos',
  description: 'Special offers and seasonal bundles on Boolos clothing and gym gear.',
  h1: 'Offers & Bundles',
  intro: 'Exclusive bundle deals and offers. Deal prices apply automatically in your cart.',
  sortLabel: 'Sort',
  sortNote: 'Sorts the products in each deal',
  sorts: { featured: 'Featured', newest: 'Newest', 'price-asc': 'Price: low to high', 'price-desc': 'Price: high to low', discount: 'Biggest discount' } as Record<string, string>,
  endsLabel: 'Until',
  packNote: 'Pick a bundle. The saving is already in the bundle price.',
  empty: 'No bundle offers running right now.',
  links: {
    'tops': { label: 'Shop all tops', href: '/collections/tops' },
    'bottoms': { label: 'Shop all bottoms', href: '/collections/bottoms' },
  } as Record<string, { label: string; href: string }>,
};
