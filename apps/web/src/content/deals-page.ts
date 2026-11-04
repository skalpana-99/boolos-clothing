/*
 * Innerwear Deals page copy. Moves to Strapi in the CMS step.
 * Each deal's headline, description, price and end date come from shop().getDeals(); only the page text and the
 * "Shop all" links live here.
 */
export const dealsPage = {
  title: 'Innerwear Deals · Comfort Outlet',
  description: 'Change Packs and buy-2 deals on underwear, vests and socks.',
  h1: 'Innerwear Deals',
  intro: 'Change Packs, then buy 2 for one price on underwear, vests and socks. Deal prices apply automatically in your cart.',
  sortLabel: 'Sort',
  sortNote: 'Sorts the products in each deal',
  sorts: { featured: 'Featured', newest: 'Newest', 'price-asc': 'Price: low to high', 'price-desc': 'Price: high to low', discount: 'Biggest discount' } as Record<string, string>,
  endsLabel: 'Until',
  packNote: 'Pick a pack. The saving is already in the pack price.',
  empty: 'No products in this deal right now.',
  links: {
    'underwear-2-for': { label: 'Shop all underwear', href: '/collections/underwear' },
    'vests-2-for': { label: 'Shop all vests', href: '/collections/vests' },
    'socks-2-for': { label: 'Shop all socks', href: '/collections/socks' },
  } as Record<string, { label: string; href: string }>,
};
