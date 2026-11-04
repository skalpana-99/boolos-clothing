/*
 * Sample shell content (announcement, menus, footer) taken word for word from the approved design.
 * It moves to Strapi in the CMS step; until then the layout reads it from here.
 * URLs are Shopify-style (/collections, /products, /pages, /policies).
 */

export interface Link {
  label: string;
  href: string;
  badge?: string;
  external?: boolean;
}

export const whatsapp = {
  number: '+94 77 287 2626',
  link: (text?: string) => `https://wa.me/94772872626${text ? `?text=${encodeURIComponent(text)}` : ''}`,
  question: 'Hi Comfort Outlet, I have a question.',
};

export const announcement = {
  label: 'Offers',
  messages: ['Innerwear Deals: buy 2 from LKR 890', 'Sale: up to 50% off', 'Cash on delivery island-wide'],
};

export const mainNav = {
  sale: { label: 'Sale', badge: 'Up to 50% off', href: '/collections/sale' } satisfies Link,
  deals: {
    label: 'Innerwear Deals',
    links: [
      { label: 'All Innerwear Deals', href: '/pages/innerwear-deals' },
      { label: 'Underwear', href: '/collections/underwear' },
      { label: 'Vests', href: '/collections/vests' },
      { label: 'Socks', href: '/collections/socks' },
      { label: 'Shop all', href: '/collections/all' },
    ] satisfies Link[],
  },
};

export const mobileUtilities: Link[] = [
  { label: 'Account', href: '/account' },
  { label: 'Track order', href: '/pages/track-order' },
  { label: 'Size guide', href: '/pages/size-guide' },
  { label: 'WhatsApp', href: whatsapp.link(), external: true },
];

export const search = { placeholder: 'Search underwear, vests, socks…', label: 'Search products' };

export const footer = {
  serviceLinks: [
    { label: 'Track your order', sub: 'Order number + mobile', href: '/pages/track-order' },
    { label: 'Wrong or damaged item', sub: 'WhatsApp us within 24 hours', href: '/policies/refund-policy' },
    { label: 'WhatsApp us', sub: whatsapp.number, href: whatsapp.link(whatsapp.question), external: true },
  ],
  blurb: 'Innerwear Deals and sale prices from our store on Duplication Road, Colombo 3.',
  columns: [
    {
      title: 'Shop',
      links: [
        { label: 'Sale', href: '/collections/sale' },
        { label: 'Innerwear Deals', href: '/pages/innerwear-deals' },
        { label: 'Underwear', href: '/collections/underwear' },
        { label: 'Vests', href: '/collections/vests' },
        { label: 'Socks', href: '/collections/socks' },
      ],
    },
    {
      title: 'Help',
      links: [
        { label: 'Track your order', href: '/pages/track-order' },
        { label: 'Delivery', href: '/policies/shipping-policy' },
        { label: 'Returns', href: '/policies/refund-policy' },
        { label: 'Size guide', href: '/pages/size-guide' },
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
    title: 'Visit us',
    address: ['Duplication Road', 'Colombo 3', 'Sri Lanka'],
    hours: [
      { days: 'Mon – Thu', time: '9.30am – 8.00pm', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday'], opens: '09:30', closes: '20:00' },
      { days: 'Fri – Sun', time: '9.30am – 8.30pm', dayOfWeek: ['Friday', 'Saturday', 'Sunday'], opens: '09:30', closes: '20:30' },
    ],
    /** For search engines (structured data). */
    street: 'Duplication Road',
    locality: 'Colombo 3',
    country: 'LK',
  },
  legal: ['Independent retailer. Brand names used for product identification only.', '© 2026 The Comfort Outlet (Pvt) Ltd'],
};
