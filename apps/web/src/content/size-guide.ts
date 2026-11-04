/*
 * Sample size charts taken word for word from the approved design. They move to Strapi in the CMS step;
 * until then the SizeGuide component and /pages/size-guide read them from here.
 */
export type SizeCategory = 'vests' | 'socks' | 'underwear';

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
  intro: 'Measure over light clothing with a soft tape, keeping it snug but not tight. Between two sizes? Take the larger one for a relaxed fit.',
  navLabel: 'Size charts',
  footnote: "Not sure? WhatsApp us your measurements and we'll help you pick. Because we don't offer returns or exchanges, it's worth checking before you order.",
  seo: { title: 'Size guide', description: 'Size charts for underwear, vests and socks.' },
};

export const sizeCharts: SizeChart[] = [
  {
    id: 'vests',
    heading: 'Vests',
    intro: 'Measure around the fullest part of your chest, under the arms.',
    shopLink: { label: 'Shop vests', href: '/collections/vests' },
    headers: ['Size', 'Chest (cm)', 'Chest (in)', 'Length (cm)'],
    rows: [
      ['S', '86 – 91', '34 – 36', '66'],
      ['M', '91 – 97', '36 – 38', '68'],
      ['L', '97 – 102', '38 – 40', '70'],
      ['XL', '102 – 107', '40 – 42', '72'],
      ['XXL', '107 – 112', '42 – 44', '74'],
    ],
  },
  {
    id: 'socks',
    heading: 'Socks',
    intro: 'Choose by your usual shoe size.',
    shopLink: { label: 'Shop socks', href: '/collections/socks' },
    headers: ['Size', 'UK shoe', 'EU shoe'],
    rows: [
      ['S/M', '5 – 8', '38 – 42'],
      ['L/XL', '9 – 12', '43 – 47'],
      ['One size (office)', '6 – 11', '39 – 45'],
    ],
  },
  {
    id: 'underwear',
    heading: 'Underwear',
    intro: 'Measure around your waist where the waistband sits.',
    shopLink: { label: 'Shop underwear', href: '/collections/underwear' },
    headers: ['Size', 'Waist (cm)', 'Waist (in)'],
    rows: [
      ['S', '71 – 76', '28 – 30'],
      ['M', '76 – 81', '30 – 32'],
      ['L', '81 – 86', '32 – 34'],
      ['XL', '86 – 91', '34 – 36'],
    ],
  },
];
