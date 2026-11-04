/*
 * Sample copy for the info pages (FAQ, About, Contact, Track order), taken from the approved design.
 * It moves to Strapi in the CMS step; until then the pages read it from here.
 * This shop has no store pickup, so the design's pickup wording is removed.
 * Links use the Shopify-style URLs (/pages, /policies, /collections).
 */
import { whatsapp } from './shell.ts';

export interface Crumb { label: string; href?: string }
export const homeCrumb: Crumb = { label: 'Home', href: '/' };

export const help = {
  heading: 'Need help?',
  body: `WhatsApp or call us on ${whatsapp.number}.`,
  link: { label: 'Contact us', href: '/pages/contact' },
};

export const faq = {
  seo: { title: 'FAQ', description: 'Delivery, cash on delivery, Koko and Mintpay, returns and sizing.' },
  title: 'FAQ',
  intro: 'Quick answers about delivery, payment and returns.',
  groups: [
    {
      heading: 'Delivery',
      items: [
        { q: 'Where do you deliver?', a: 'Anywhere in Sri Lanka, by courier. See [Delivery](/policies/shipping-policy) for charges.' },
        { q: 'How do I track my order?', a: 'Use [Track your order](/pages/track-order) with your order number and mobile. We also send a tracking link when the courier collects your parcel.' },
        { q: 'Do you ship outside Sri Lanka?', a: 'Not at the moment. We deliver within Sri Lanka only.' },
      ],
    },
    {
      heading: 'Payment',
      items: [
        { q: 'Can I pay cash on delivery?', a: 'Yes. Choose cash on delivery at checkout and pay the courier when your order arrives. We may call to confirm your order first.' },
        { q: 'How do Koko and Mintpay work?', a: "Both let you split your payment into instalments. Choose Koko or Mintpay at checkout and you'll complete the plan on their secure page." },
        { q: 'Which cards do you accept?', a: 'Visa, Mastercard and American Express, processed securely by Payable.' },
        { q: 'Do prices include tax?', a: 'The price you see is the price you pay. There are no extra taxes added at checkout.' },
      ],
    },
    {
      heading: 'Returns & sizing',
      items: [
        { q: 'Can I return or exchange an item?', a: "We don't offer returns or exchanges. If something arrives wrong or damaged, WhatsApp us within 24 hours of delivery with photos and we'll arrange a replacement or refund. [Read the returns policy](/policies/refund-policy)." },
        { q: 'How do I find my size?', a: "Each product links to our [size guide](/pages/size-guide). If you're between sizes, take the larger one, or WhatsApp us your measurements." },
        { q: 'Why is some stock on sale?', a: "Our store is changing to focus on innerwear, so we're clearing genuine stock from the other brands we've carried at up to 50% off. Quantities are limited and items disappear once sold out." },
      ],
    },
  ],
};

export const about = {
  seo: { title: 'About us', description: 'A Colombo concept store for premium everyday essentials.' },
  image: { src: '/images/site/pexels-4440574.jpeg', alt: 'Folded everyday essentials (sample image)' },
  eyebrow: 'About Comfort Outlet',
  title: 'Everyday essentials, chosen carefully.',
  paragraphs: [
    'Comfort Outlet is a curated concept store for premium everyday essentials, on Duplication Road in Colombo 3. We focus on the pieces you wear every day: our own CO vests and socks, plus underwear from XYXX, with Innerwear Deals and Change Packs that make it easy to stock up.',
    "We're narrowing our store to do innerwear properly. That's why you'll also find a sale: genuine stock from the brands we've carried, moving on at lower prices.",
    'Shop online with island-wide delivery and cash on delivery.',
  ],
  buttons: [
    { label: 'Innerwear Deals', href: '/pages/innerwear-deals' },
    { label: 'Shop the sale', href: '/collections/sale' },
    { label: 'Visit the store', href: '/pages/contact' },
  ],
  legal: 'Independent retailer. Brand names used for product identification only.',
};

export const contact = {
  seo: { title: 'Contact us', description: 'Visit Comfort Outlet on Duplication Road, Colombo 3, or reach us on WhatsApp.' },
  title: 'Contact us',
  intro: "The fastest way to reach us is WhatsApp. We're also happy to see you in store.",
  cards: {
    whatsapp: { label: 'WhatsApp or call', value: whatsapp.number, cta: { label: 'Chat on WhatsApp', href: whatsapp.link(whatsapp.question) } },
    visit: {
      label: 'Visit the store',
      lines: ['The Comfort Outlet (Pvt) Ltd', 'Duplication Road, Colombo 3, Sri Lanka'],
      cta: { label: 'Open in Google Maps', href: 'https://www.google.com/maps/search/?api=1&query=Comfort%20Outlet%2C%20Duplication%20Road%2C%20Colombo%203%2C%20Sri%20Lanka' },
    },
    hours: { label: 'Opening hours', rows: [{ term: 'Mon – Thu', def: '9.30am – 8.00pm' }, { term: 'Fri – Sun', def: '9.30am – 8.30pm' }] },
  },
  form: {
    heading: 'Send us a message',
    intro: "Questions about sizing, an order or stock? Leave a message and we'll get back to you. For an existing order, include your order number.",
    sideLink: { label: 'Track an order instead', href: '/pages/track-order' },
    submit: 'Send message',
    // The demo's confirmation text was not observable; this is a plain stand-in.
    thanks: "Thank you. We've received your message and will get back to you soon.",
    fields: {
      name: { label: 'Name' },
      mobile: { label: 'Mobile number', placeholder: '077 123 4567' },
      email: { label: 'Email (optional)' },
      message: { label: 'Message' },
    },
  },
};

export const track = {
  seo: { title: 'Track your order', description: 'Check your Comfort Outlet order status with your order number and mobile.' },
  title: 'Track your order',
  intro: 'Enter the order number from your confirmation and the mobile number you used at checkout. No account needed.',
  fields: {
    number: { label: 'Order number', placeholder: 'CO-10241' },
    mobile: { label: 'Mobile used at checkout', placeholder: '077 123 4567' },
  },
  submit: 'Track',
  // The demo has no "not found" copy; plain sentence.
  notFound: "We couldn't find that order yet. Check the order number and mobile number, or WhatsApp us and we'll help.",
  whatsappLabel: 'WhatsApp us',
  whatsappText: (n: string) => `Hi, I have a question about order ${n}.`,
};
