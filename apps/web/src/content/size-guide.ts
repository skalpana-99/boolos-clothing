/*
 * Size charts for Boolos. Moves to Strapi in the CMS step;
 * until then the SizeGuide component and /pages/size-guide read them from here.
 */
export type SizeCategory = 'tops' | 'bottoms' | 'accessories';

export interface SizeChart {
  id: SizeCategory;
  heading: string;
  intro: string;
  shopLink: { label: string; href: string };
  headers: string[];
  rows: string[][];
}

export const sizeGuide = {
  title: 'Size guide',
  intro: 'Measure over light clothing with a soft tape, keeping it snug but not tight. Between two sizes? Take the larger one for an oversized relaxed fit.',
  navLabel: 'Size charts',
  footnote: "Not sure? WhatsApp us your measurements and we will help you pick.",
  seo: { title: 'Size guide', description: 'Size charts for tops, t-shirts, pants, and accessories.' },
};

export const sizeCharts: SizeChart[] = [
  {
    id: 'tops',
    heading: 'T-Shirts & Tops',
    intro: 'Measurements are for the garment laid flat. Fits true to size with a modern relaxed drape.',
    shopLink: { label: 'Shop tops', href: '/collections/tops' },
    headers: ['Size', 'Chest (in)', 'Length (in)', 'Shoulder (in)'],
    rows: [
      ['S', '38 - 40', '27', '18'],
      ['M', '40 - 42', '28', '19'],
      ['L', '42 - 44', '29', '20'],
      ['XL', '44 - 46', '30', '21'],
      ['XXL', '46 - 48', '31', '22'],
    ],
  },
  {
    id: 'bottoms',
    heading: 'Pants & Bottoms',
    intro: 'Relaxed fit through the hip and leg with an elasticated waistband.',
    shopLink: { label: 'Shop bottoms', href: '/collections/bottoms' },
    headers: ['Size', 'Waist (in)', 'Hip (in)', 'Length (in)'],
    rows: [
      ['S', '28 - 30', '38', '39'],
      ['M', '30 - 32', '40', '40'],
      ['L', '32 - 34', '42', '41'],
      ['XL', '34 - 36', '44', '42'],
    ],
  },
  {
    id: 'accessories',
    heading: 'Accessories & Gear',
    intro: 'Our accessories and fitness gear are designed to fit all body types.',
    shopLink: { label: 'Shop accessories', href: '/collections/accessories' },
    headers: ['Item', 'Size', 'Details'],
    rows: [
      ['Training Socks', 'One size', 'Fits shoe size UK 6 - 11'],
      ['Wrist Wraps', 'One size', 'Adjustable thumb loop and strap'],
      ['Gym Towel', 'One size', '100cm x 50cm quick-dry microfiber'],
      ['Insulated Bottle', '750 ml', 'Double-wall stainless steel'],
      ['Protein Shaker', '700 ml', 'BPA-free with stainless whisk ball'],
    ],
  },
];
