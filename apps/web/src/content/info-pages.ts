/*
 * Copy for the info pages (FAQ, About, Contact, Track order) for Boolos.
 * Moves to Strapi in the CMS step.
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
  seo: { title: 'FAQ', description: 'Answers about delivery, orders, card payments and sizing.' },
  title: 'Frequently Asked Questions',
  intro: 'Quick answers about delivery, payment, sizing and exchanges.',
  groups: [
    {
      heading: 'Delivery & Shipping',
      items: [
        { q: 'Where do you deliver?', a: 'We deliver island-wide to all 25 districts in Sri Lanka via registered couriers.' },
        { q: 'How much does delivery cost?', a: 'Orders over Rs 10,000 get free delivery. For orders under Rs 10,000, we charge a flat fee of Rs 450.' },
        { q: 'How long does delivery take?', a: 'Delivery takes 2 to 4 working days after dispatch.' },
        { q: 'How do I track my order?', a: 'Use our [Track your order](/pages/track-order) page with your order number and mobile phone number.' },
      ],
    },
    {
      heading: 'Payments',
      items: [
        { q: 'Which payment methods do you accept?', a: 'We accept Visa and Mastercard credit and debit cards processed through PAYable.' },
        { q: 'Is card payment secure?', a: 'Yes. All payments are processed on PAYable’s secure checkout. Boolos does not store your card details.' },
      ],
    },
    {
      heading: 'Sizing & Exchanges',
      items: [
        { q: 'How do sizes run?', a: 'The Loyalty T and Boyfriend Pants have an oversized, relaxed fit. The camis and tanks have a fitted, true-to-size cut. Check our [size guide](/pages/size-guide) or WhatsApp us for advice.' },
        { q: 'Can I exchange an item?', a: 'Yes. We offer 7-day exchanges on unworn clothing with original tags attached. Fitness accessories cannot be exchanged once opened.' },
      ],
    },
  ],
};

export const about = {
  seo: { title: 'About us', description: 'Everyday clothing and active lifestyle pieces for young Sri Lanka.' },
  image: { src: '/img/1000443546.jpg', alt: 'Model wearing Boolos Drop 01' },
  eyebrow: 'About Boolos',
  title: 'Wear it your way. Made for the everyday.',
  paragraphs: [
    'Boolos is an online clothing and active lifestyle brand based in Sri Lanka.',
    'Our pieces are designed for effortless daily wear: oversized tees in heavyweight cotton, double-strap camis in soft stretch rib, and relaxed wide-leg pants that move from training sessions to weekend downtime.',
    'Every piece in Drop 01 is designed to mix and match. Delivered island-wide to all 25 districts.',
  ],
  buttons: [
    { label: 'Shop Drop 01', href: '/collections/all' },
    { label: 'T-Shirts & Tops', href: '/collections/tops' },
    { label: 'Contact us', href: '/pages/contact' },
  ],
  legal: 'Boolos Apparel (Pvt) Ltd. All rights reserved.',
};

export const contact = {
  seo: { title: 'Contact us', description: 'Questions about sizing, your order or an exchange? Reach Boolos on WhatsApp or online.' },
  title: 'Contact us',
  intro: 'The fastest way to reach us is WhatsApp. You can also send us a message below.',
  cards: {
    whatsapp: {
      label: 'WhatsApp or call',
      value: whatsapp.number,
      cta: { label: 'Chat on WhatsApp', href: whatsapp.link(whatsapp.question) },
    },
    visit: {
      label: 'Brand studio',
      lines: ['Boolos Apparel (Pvt) Ltd', 'Colombo, Sri Lanka'],
      cta: { label: 'Visit Instagram', href: 'https://instagram.com/boolos.lk' },
    },
    hours: {
      label: 'Support hours',
      rows: [
        { term: 'Mon – Fri', def: '9.00am – 7.00pm' },
        { term: 'Sat – Sun', def: '10.00am – 5.00pm' },
      ],
    },
  },
  form: {
    heading: 'Send us a message',
    intro: 'Questions about sizing, an order or stock? Leave a message and we will get back to you. For an existing order, include your order number.',
    sideLink: { label: 'Track an order instead', href: '/pages/track-order' },
    submit: 'Send message',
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
  seo: { title: 'Track your order', description: 'Check your Boolos order status with your order number and mobile.' },
  title: 'Track your order',
  intro: 'Enter the order number from your confirmation and the mobile number you used at checkout. No account needed.',
  fields: {
    number: { label: 'Order number', placeholder: 'BLS-10001' },
    mobile: { label: 'Mobile used at checkout', placeholder: '077 123 4567' },
  },
  submit: 'Track',
  notFound: "We couldn't find that order yet. Check the order number and mobile number, or WhatsApp us and we'll help.",
  whatsappLabel: 'WhatsApp us',
  whatsappText: (n: string) => `Hi, I have a question about order ${n}.`,
};
