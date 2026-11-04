/*
 * Home page copy: headings, banner text, button labels and links, in the demo's order.
 * Moves to Strapi in the CMS step. Which products appear, and their prices, always come from shop().
 * Links use the shop's Shopify-style addresses.
 */
export type Tone = 'ink' | 'sand';
export interface BannerCopy { href: string; eyebrow: string; headline: string; body: string; cta: string; tone: Tone; /** Second headline line stays full strength (the hero sale tile). */ plain?: boolean }
export interface Tile { name: string; badge: string; count: string; href: string; tone: 'sand' | 'steel' | 'ink-soft' | 'ink'; image?: { url: string; alt: string } }

export const home = {
  title: 'Comfort Outlet · Innerwear Deals & Sale up to 50% off',
  /** The page's main heading, for screen readers and search engines (the design has no visible one). */
  heading: 'Comfort Outlet: Innerwear Deals on underwear, vests and socks, and a sale up to 50% off',
  description: 'Innerwear Deals on underwear, vests and socks, plus a sale on genuine stock at up to 50% off. Island-wide delivery and cash on delivery.',

  heroPair: {
    label: 'Offers',
    banners: [
      { href: '/collections/sale', eyebrow: 'Sale', headline: 'Up to\n50% off', body: 'Genuine stock from the brands we carry. Limited sizes.', cta: 'Shop the sale', tone: 'ink', plain: true },
      { href: '/pages/innerwear-deals', eyebrow: 'Innerwear Deals · Time to Change', headline: 'Change Packs\nfrom LKR 2,290', body: 'Fresh vests, underwear and socks in value packs.', cta: 'Shop deals', tone: 'sand' },
    ] as BannerCopy[],
  },

  quickLinks: {
    label: 'Quick links',
    items: [
      { label: 'Underwear', href: '/collections/underwear' },
      { label: 'Vests', href: '/collections/vests' },
      { label: 'Socks', href: '/collections/socks' },
      { label: 'Sale', sublabel: 'Up to 50% off', href: '/collections/sale', primary: true },
    ] as { label: string; sublabel?: string; href: string; primary?: boolean }[],
  },

  dealsRow: {
    id: 'deals-h',
    heading: 'Innerwear Deals',
    viewAll: { label: 'View all', href: '/pages/innerwear-deals' },
    handles: ['vest-change-pack', 'underwear-change-pack', 'socks-change-pack', 'xyxx-modal-trunk', 'co-classic-crew-vest', 'co-everyday-crew-socks', 'xyxx-cotton-brief', 'co-ribbed-tank-vest'],
  },

  innerwearPair: {
    label: 'Innerwear offers',
    banners: [
      { href: '/collections/underwear', eyebrow: 'Innerwear Deals · Underwear', headline: 'Any 2 trunks or briefs\nfor LKR 4,490', body: 'Mix styles, sizes and colours.', cta: 'Shop underwear', tone: 'ink' },
      { href: '/collections/vests', eyebrow: 'Innerwear Deals · Vests', headline: 'Any 2 CO vests\nfor LKR 2,290', body: 'Crew, tank, V-neck and gym vests.', cta: 'Shop vests', tone: 'sand' },
    ] as BannerCopy[],
  },

  highestRow: {
    id: 'highest-h',
    heading: 'Highest discounts',
    viewAll: { label: 'View all', href: '/collections/sale?sort=discount' },
    limit: 8,
  },

  topsBanner: {
    label: 'Sale offer',
    banner: { href: '/collections/sale?category=tops', eyebrow: 'Sale · Tops', headline: 'Tees, shirts and jackets\nup to 50% off', body: 'Genuine stock from the brands we carry. Limited sizes.', cta: 'Shop tops', tone: 'ink' } as BannerCopy,
  },

  categoryTiles: {
    id: 'categories-h',
    heading: 'Shop the sale by category',
    viewAll: { label: 'View all', href: '/collections/sale' },
    tiles: [
      { name: 'Tops', badge: 'Up to 50% off', count: '8 styles', href: '/collections/sale?category=tops', tone: 'sand' },
      { name: 'Underwear', badge: 'Up to 47% off', count: '3 styles', href: '/collections/sale?category=underwear', tone: 'steel' },
      { name: 'Bottoms', badge: 'Up to 43% off', count: '3 styles', href: '/collections/sale?category=bottoms', tone: 'ink-soft' },
      { name: 'Vests', badge: 'Up to 39% off', count: '1 style', href: '/collections/sale?category=vests', tone: 'sand' },
      { name: 'Socks', badge: 'Up to 41% off', count: '1 style', href: '/collections/sale?category=socks', tone: 'steel' },
    ] as Tile[],
  },

  collectionBanner: {
    label: 'Featured collection',
    banner: { href: '/collections/sale?price=0-1999', eyebrow: 'Featured collection · Sale', headline: 'Under LKR 1,999', body: '9 sale styles at LKR 1,999 or less, while stock lasts.', cta: 'Shop the collection', tone: 'ink' } as BannerCopy,
  },

  featuredRow: {
    id: 'featured-h',
    heading: 'Featured on sale',
    viewAll: { label: 'View all', href: '/collections/sale' },
    handles: ['clr-lounge-pants', 'clr-w-vneck-tee', 'clr-swim-shorts', 'clr-henley-tee', 'clr-co-pattern-socks', 'clr-co-colour-vest', 'clr-xyxx-printed-trunk', 'clr-chino-shorts'],
  },

  morePair: {
    label: 'More offers',
    banners: [
      { href: '/collections/socks', eyebrow: 'Innerwear Deals · Socks', headline: 'Any 2 pairs\nfor LKR 890', body: 'Crew, ankle, no-show and office socks.', cta: 'Shop socks', tone: 'sand' },
      { href: '/collections/sale?gender=women', eyebrow: 'Sale · Women', headline: "Women's sale\nup to 47% off", body: 'Bralettes, briefs and tees, while stock lasts.', cta: "Shop women's sale", tone: 'ink' },
    ] as BannerCopy[],
  },

  /* The demo's fourth cell ("Pickup in Colombo 3") is dropped: this shop has no store pickup. */
  trust: {
    label: 'Why shop with us',
    items: [
      { number: '01', title: 'Island-wide delivery', body: 'Courier to anywhere in Sri Lanka', icon: 'truck' },
      { number: '02', title: 'Cash on delivery', body: 'Pay when your order arrives', icon: 'banknote' },
      { number: '03', title: 'Koko & Mintpay', body: 'Split it into 3 instalments', icon: 'credit-card' },
    ],
  },
};
