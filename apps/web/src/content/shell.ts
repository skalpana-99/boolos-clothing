/*
 * Shell content (announcement, menus, footer) for Boolos.
 * Moves to Strapi in the CMS step; until then the layout reads it from here.
 * URLs are Shopify-style (/collections, /products, /pages, /policies).
 */

export interface Link {
  label: string;
  href: string;
  badge?: string;
  external?: boolean;
}

export const whatsapp = {
  number: '+94 77 123 4567',
  link: (text?: string) => `https://wa.me/94771234567${text ? `?text=${encodeURIComponent(text)}` : ''}`,
  question: 'Hi Boolos, I have a question.',
};

export const announcement = {
  label: 'Drop 01',
  messages: [
    'Drop 01 is now live',
    'Free island-wide delivery on orders over Rs 10,000',
    'Wear it your way · Designed to mix'
  ],
};

export const mainNav = {
  sale: { label: 'Sale', badge: 'Launch deals', href: '/collections/sale' } satisfies Link,
  deals: {
    label: 'Categories',
    links: [
      { label: 'All Products', href: '/collections/all' },
      { label: 'T-shirts', href: '/collections/t-shirts' },
      { label: 'Tops', href: '/collections/tops' },
      { label: 'Bottoms', href: '/collections/bottoms' },
      { label: 'Accessories', href: '/collections/accessories' },
    ] satisfies Link[],
  },
};

export const mobileUtilities: Link[] = [
  { label: 'Account', href: '/account' },
  { label: 'Track order', href: '/pages/track-order' },
  { label: 'Size guide', href: '/pages/size-guide' },
  { label: 'WhatsApp', href: whatsapp.link(), external: true },
];

export const search = { placeholder: 'Search tees, tops, pants, accessories…', label: 'Search products' };

export const footer = {
  serviceLinks: [
    { label: 'Track your order', sub: 'Order number + mobile', href: '/pages/track-order' },
    { label: 'Island-wide delivery', sub: 'Delivered to all 25 districts', href: '/policies/shipping-policy' },
    { label: 'WhatsApp us', sub: whatsapp.number, href: whatsapp.link(whatsapp.question), external: true },
  ],
  blurb: 'Everyday oversized tees, stretch rib camis and relaxed fits. Designed to mix. Delivered island-wide in Sri Lanka.',
  columns: [
    {
      title: 'Shop',
      links: [
        { label: 'Shop all', href: '/collections/all' },
        { label: 'Women', href: '/collections/women' },
        { label: 'Men', href: '/collections/men' },
        { label: 'T-shirts', href: '/collections/t-shirts' },
        { label: 'Tops', href: '/collections/tops' },
        { label: 'Bottoms', href: '/collections/bottoms' },
        { label: 'Accessories', href: '/collections/accessories' },
        { label: 'Sale', href: '/collections/sale' },
      ],
    },
    {
      title: 'Help',
      links: [
        { label: 'Track your order', href: '/pages/track-order' },
        { label: 'Delivery', href: '/policies/shipping-policy' },
        { label: 'Returns & exchanges', href: '/policies/refund-policy' },
        { label: 'FAQ', href: '/pages/faq' },
        { label: 'Contact us', href: '/pages/contact' },
      ],
    },
    {
      title: 'Company',
      links: [
        { label: 'About us', href: '/pages/about' },
        { label: 'Privacy policy', href: '/policies/privacy-policy' },
        { label: 'Terms & conditions', href: '/policies/terms-of-service' },
      ],
    },
  ] satisfies { title: string; links: Link[] }[],
  visit: {
    title: 'Boolos Online Store',
    address: ['Colombo', 'Sri Lanka'],
    hours: [
      { days: 'Mon - Fri', time: '9.00am - 6.00pm', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], opens: '09:00', closes: '18:00' },
    ],
    street: 'Online Store',
    locality: 'Colombo',
    country: 'LK',
  },
  legal: ['Boolos clothing and lifestyle.', '© 2026 Boolos. All rights reserved.'],
};
