/*
 * Policy pages for Boolos. Moves to Strapi in the CMS step; the route /policies/[slug] reads it.
 */
import { whatsapp } from './shell.ts';

export type Block = { p: string } | { ul: string[] } | { ol: string[] };
export interface PolicySection { heading?: string; blocks: Block[] }
export interface Policy {
  handle: string;
  title: string;
  seo: { title: string; description: string };
  intro?: string;
  draft: string;
  sections: PolicySection[];
  helpAside?: boolean;
}

export const policies: Policy[] = [
  {
    handle: 'refund-policy',
    title: 'Returns and Exchanges',
    seo: { title: 'Returns & Exchanges', description: 'Our 7-day exchange policy for unworn items with tags.' },
    intro: 'You can exchange unworn items with tags within 7 days of delivery.',
    draft: 'Boolos policy guidelines.',
    helpAside: true,
    sections: [
      {
        heading: '7-day exchange policy',
        blocks: [{ p: 'We accept exchanges within 7 days of delivery for items that are unworn, unwashed, and have all original tags attached. Items must be in their original condition.' }],
      },
      {
        heading: 'Non-exchangeable items',
        blocks: [{ p: 'For hygiene reasons, fitness accessories (such as socks and towels) cannot be returned or exchanged once opened, unless there is a manufacturing defect.' }],
      },
      {
        heading: 'Wrong or damaged items',
        blocks: [
          { p: 'If your order arrives with a damaged or incorrect piece:' },
          {
            ol: [
              `[WhatsApp us](${whatsapp.link('Hi, my order arrived wrong or damaged. My order number is ')}) within 24 hours of delivery.`,
              'Include your order number and photos of the item.',
              'We will arrange a swift replacement or resolution.',
            ],
          },
        ],
      },
    ],
  },
  {
    handle: 'shipping-policy',
    title: 'Delivery',
    seo: { title: 'Delivery Policy', description: 'Island-wide delivery to all 25 districts in Sri Lanka.' },
    intro: 'Island-wide courier delivery to all 25 districts.',
    draft: 'Boolos delivery guidelines.',
    helpAside: true,
    sections: [
      {
        heading: 'Delivery times and rates',
        blocks: [
          { p: 'We deliver to all 25 districts in Sri Lanka via registered couriers.' },
          {
            ul: [
              'Orders over Rs 10,000 qualify for free island-wide delivery.',
              'Orders under Rs 10,000 have a flat delivery fee of Rs 450.',
              'Standard delivery takes 2 to 4 working days.',
            ],
          },
        ],
      },
      {
        heading: 'Order tracking',
        blocks: [
          { p: 'Once your order is dispatched, you will receive tracking updates via SMS and email. You can also track your order directly on our website using your order number and phone number.' },
        ],
      },
    ],
  },
  {
    handle: 'privacy-policy',
    title: 'Privacy Policy',
    seo: { title: 'Privacy Policy', description: 'How Boolos collects, uses and protects your personal information.' },
    intro: 'How we collect, use and protect your personal information.',
    draft: 'Boolos privacy guidelines.',
    helpAside: false,
    sections: [
      {
        heading: 'Information we collect',
        blocks: [
          { p: 'When you place an order or create an account, we collect your name, email, phone number, and delivery address to fulfill your order.' },
          { p: 'Payment details are processed securely by our certified payment partner PAYable. Boolos never sees or stores your full card information.' },
        ],
      },
      {
        heading: 'How we use your details',
        blocks: [
          { p: 'Your information is used strictly to process orders, send delivery updates, and provide customer support.' },
        ],
      },
    ],
  },
  {
    handle: 'terms-of-service',
    title: 'Terms of Service',
    seo: { title: 'Terms & Conditions', description: 'The terms that apply when you shop with Boolos.' },
    intro: 'The terms that apply when you shop with Boolos.',
    draft: 'Boolos terms of service.',
    helpAside: false,
    sections: [
      {
        heading: 'General terms',
        blocks: [
          { p: 'By placing an order on boolos.lk, you agree to these terms and conditions. All prices are in Sri Lankan Rupees (LKR).' },
        ],
      },
      {
        heading: 'Orders and payments',
        blocks: [
          { p: 'Orders are subject to product availability and payment verification through PAYable.' },
        ],
      },
    ],
  },
];

export const policyByHandle = (handle: string) => policies.find((p) => p.handle === handle);
