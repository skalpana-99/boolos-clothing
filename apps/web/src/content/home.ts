/*
 * Home page copy for Boolos.
 * Moves to Strapi in the CMS step. Which products appear, and their prices, always come from shop().
 * Links use the shop's Shopify-style addresses.
 */
export type Tone = 'ink' | 'sand';
export interface BannerCopy { href: string; eyebrow: string; headline: string; body: string; cta: string; tone: Tone; plain?: boolean }
export interface Tile { name: string; badge: string; count: string; href: string; tone: 'sand' | 'steel' | 'ink-soft' | 'ink'; image?: { url: string; alt: string } }

export const home = {
  title: 'Boolos · Everyday Clothing & Active Lifestyle | Drop 01',
  heading: 'Boolos: Wear it your way. Drop 01 now live.',
  description: 'Our everyday oversized tees, stretch rib camis and relaxed wide-leg pants. Delivered island-wide in Sri Lanka.',

  heroPair: {
    label: 'Drop 01',
    banners: [
      { href: '/collections/all', eyebrow: 'Drop 01 · Now live', headline: 'Wear it\nyour way.', body: 'Our everyday essentials in heavyweight cotton and soft rib.', cta: 'Shop now', tone: 'ink', plain: true },
      { href: '/products/loyalty-t', eyebrow: 'The Loyalty T · Rs 1,700', headline: 'Loyal to\nthe everyday.', body: 'Oversized, dropped shoulder tee. The one you keep reaching for.', cta: 'Shop the tee', tone: 'sand' },
    ] as BannerCopy[],
  },

  quickLinks: {
    label: 'Shop by collection',
    items: [
      { label: 'All Products', href: '/collections/all' },
      { label: 'Women', href: '/collections/women' },
      { label: 'Men', href: '/collections/men' },
      { label: 'Sale', sublabel: 'Launch deals', href: '/collections/sale', primary: true },
    ] as { label: string; sublabel?: string; href: string; primary?: boolean }[],
  },

  dealsRow: {
    id: 'deals-h',
    heading: 'The Edit',
    viewAll: { label: 'View all', href: '/collections/all' },
    handles: ['loyalty-t', 'two-tone-cami', 'boyfriend-pants', 't-shape-tank-top', 'insulated-bottle', 'protein-shaker', 'wrist-wraps', 'training-socks'],
  },

  innerwearPair: {
    label: 'Featured collections',
    banners: [
      { href: '/collections/women', eyebrow: 'Drop 01 · Women', headline: 'Layers, rib\nand wide legs.', body: 'Designed for effortless everyday wear.', cta: 'Shop women', tone: 'ink' },
      { href: '/collections/men', eyebrow: 'Drop 01 · Men', headline: 'Oversized tees\nand relaxed fits.', body: 'Everyday cotton tees that hold their shape.', cta: 'Shop men', tone: 'sand' },
    ] as BannerCopy[],
  },

  highestRow: {
    id: 'highest-h',
    heading: 'On Sale',
    viewAll: { label: 'View all', href: '/collections/sale?sort=discount' },
    limit: 8,
  },

  topsBanner: {
    label: 'The Loyalty T',
    banner: { href: '/products/loyalty-t', eyebrow: 'Drop 01', headline: 'Two colours.\nZero rules.', body: 'Olive green and Navy blue in sizes XS to XL.', cta: 'Shop Loyalty T', tone: 'ink' } as BannerCopy,
  },

  categoryTiles: {
    id: 'categories-h',
    heading: 'Shop by category',
    viewAll: { label: 'View all', href: '/collections/all' },
    tiles: [
      { name: 'T-shirts', badge: 'Heavyweight', count: '2 colours', href: '/collections/t-shirts', tone: 'sand' },
      { name: 'Tops', badge: 'Stretch rib', count: '2 styles', href: '/collections/tops', tone: 'steel' },
      { name: 'Bottoms', badge: 'Wide leg', count: '1 style', href: '/collections/bottoms', tone: 'ink-soft' },
      { name: 'Accessories', badge: 'Training & recovery', count: '9 styles', href: '/collections/accessories', tone: 'sand' },
    ] as Tile[],
  },

  collectionBanner: {
    label: 'Training Accessories',
    banner: { href: '/collections/accessories', eyebrow: 'Fitness Essentials', headline: 'Built for\nyour routine.', body: 'Bottles, wraps, mats and slides for training days.', cta: 'Shop accessories', tone: 'ink' } as BannerCopy,
  },

  featuredRow: {
    id: 'featured-h',
    heading: 'Drop 01 Collection',
    viewAll: { label: 'View all', href: '/collections/all' },
    handles: ['loyalty-t', 'two-tone-cami', 'boyfriend-pants', 'yoga-mat', 'recovery-slides', 'classic-slides', 'insulated-bottle', 'protein-shaker'],
  },

  morePair: {
    label: 'Shop the look',
    banners: [
      { href: '/products/two-tone-cami', eyebrow: 'The Cami', headline: 'Two Tone\nBoolos Cami', body: 'Layered look with double straps and stretch rib.', cta: 'Shop cami', tone: 'sand' },
      { href: '/products/boyfriend-pants', eyebrow: 'The Bottoms', headline: 'The Boyfriend\nPants', body: 'Wide-leg drawstring pants in brushed fleece.', cta: 'Shop pants', tone: 'ink' },
    ] as BannerCopy[],
  },

  trust: {
    label: 'Why shop with us',
    items: [
      { number: '01', title: 'Island-wide delivery', body: 'Delivered to all 25 districts in Sri Lanka', icon: 'truck' },
      { number: '02', title: 'Free delivery', body: 'On all orders over Rs 10,000', icon: 'banknote' },
      { number: '03', title: 'Secure card pay', body: 'Card payments handled through PAYable', icon: 'credit-card' },
    ],
  },
};
