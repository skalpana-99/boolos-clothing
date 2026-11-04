/*
 * Policy pages, copied word for word from the approved design INCLUDING its "Draft wording" notes and "[CO to ...]"
 * to-dos (the client sends final wording later). Moves to Strapi in the CMS step; the route /policies/[slug] reads it.
 * This shop has no store pickup: the design's pickup wording is removed.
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
  /** Show the "Need help?" card beside the text. */
  helpAside?: boolean;
}

const innerwearDescription = 'Innerwear Deals on underwear, vests and socks, plus a sale on genuine stock at up to 50% off. Island-wide delivery and cash on delivery.';

export const policies: Policy[] = [
  {
    handle: 'refund-policy',
    title: 'Returns',
    seo: { title: 'Returns', description: 'Our returns policy, and what to do if an item arrives wrong or damaged.' },
    intro: "Please check sizes before you order. We don't offer returns or exchanges.",
    draft: '**Draft wording.** Based on the policy CO shared in the requirements. CO to supply final approved wording.',
    helpAside: true,
    sections: [
      {
        heading: 'No returns or exchanges',
        blocks: [{ p: "Because we sell innerwear and socks, we can't accept returns or exchanges, including for change of mind or the wrong size. Our [size guide](/pages/size-guide) is linked from every product, and we're happy to help you choose on WhatsApp before you order." }],
      },
      {
        heading: 'Wrong or damaged items',
        blocks: [
          { p: 'If your order arrives with the wrong item, or an item is damaged:' },
          {
            ol: [
              `[WhatsApp us](${whatsapp.link('Hi, my order arrived wrong or damaged. My order number is ')}) within **24 hours of delivery**.`,
              'Include your order number and clear photos of the item and packaging.',
              "We'll check and arrange a replacement or a refund.",
            ],
          },
          { p: "Requests made more than 24 hours after delivery can't be accepted." },
        ],
      },
      {
        heading: 'Refunds',
        blocks: [{ p: '[CO to confirm how approved refunds are made, including for cash on delivery orders, and how long they take.]' }],
      },
    ],
  },
  {
    handle: 'shipping-policy',
    title: 'Delivery',
    seo: { title: 'Delivery', description: 'Island-wide delivery and cash on delivery.' },
    intro: 'Island-wide delivery by courier.',
    draft: "**Draft wording.** Courier partner, delivery charges and delivery times are placeholders until CO receives the courier's rate card. CO to supply final wording.",
    helpAside: true,
    sections: [
      {
        heading: 'Delivery',
        blocks: [
          {
            ul: [
              '**Where:** anywhere in Sri Lanka, by courier.',
              '**Charge:** LKR 450 per order, shown at checkout before you pay.',
              "**Timing:** we'll confirm delivery times with our courier partner. You'll get a tracking link when your parcel is dispatched.",
              '**Cash on delivery:** available on all delivery orders. Please have the exact amount ready.',
            ],
          },
          { p: "We don't deliver outside Sri Lanka at the moment." },
        ],
      },
      {
        heading: 'Tracking',
        blocks: [{ p: 'Check your order any time on [Track your order](/pages/track-order) with your order number and mobile.' }],
      },
    ],
  },
  {
    handle: 'privacy-policy',
    title: 'Privacy policy',
    seo: { title: 'Privacy policy', description: innerwearDescription },
    draft: "**Draft wording.** This is an outline only, not legal advice. CO to supply approved privacy wording before launch, reviewed against Sri Lanka's Personal Data Protection Act.",
    sections: [
      { blocks: [{ p: 'This policy explains what personal information The Comfort Outlet (Pvt) Ltd collects through this website and how we use it.' }] },
      {
        heading: 'What we collect',
        blocks: [
          {
            ul: [
              'Your name, mobile number and, if you give it, your email address.',
              'Delivery addresses and order details.',
              'Messages you send us through the contact form or WhatsApp.',
              'Basic usage information, through analytics and advertising tools (to be confirmed).',
            ],
          },
        ],
      },
      {
        heading: 'How we use it',
        blocks: [
          {
            ul: [
              'To process, deliver and support your orders.',
              'To contact you about your order by SMS, WhatsApp, phone or email.',
              'To run your account, if you create one.',
            ],
          },
        ],
      },
      { heading: 'Payments', blocks: [{ p: "Card, Koko and Mintpay payments are handled by those providers. We don't store your card details." }] },
      { heading: 'Sharing', blocks: [{ p: 'We share delivery details with our courier partner so they can deliver your order. [CO to list other processors.]' }] },
      { heading: 'Your choices', blocks: [{ p: '[CO to describe how customers can access, correct or delete their information, and how to contact you about privacy.]' }] },
    ],
  },
  {
    handle: 'terms-of-service',
    title: 'Terms & conditions',
    seo: { title: 'Terms & conditions', description: innerwearDescription },
    draft: '**Draft wording.** This is an outline only, not legal advice. CO to supply approved website and online sales terms before launch.',
    sections: [
      { blocks: [{ p: 'These terms apply when you use this website or place an order with The Comfort Outlet (Pvt) Ltd.' }] },
      {
        heading: 'Orders',
        blocks: [{ p: "Your order is confirmed once you receive an order number. Stock is shared with our store, so in rare cases an item may sell out before your order is processed. If that happens we'll contact you and refund any payment for that item." }],
      },
      {
        heading: 'Prices',
        blocks: [{ p: 'Prices are in Sri Lankan rupees (LKR). The price shown at checkout is the price you pay. Sale and Innerwear Deal prices apply while stock lasts or until the dates shown.' }],
      },
      { heading: 'Delivery', blocks: [{ p: 'See [Delivery](/policies/shipping-policy).' }] },
      { heading: 'Returns', blocks: [{ p: 'See our [returns policy](/policies/refund-policy).' }] },
      { heading: 'Brand names', blocks: [{ p: 'Independent retailer. Brand names used for product identification only.' }] },
      { heading: 'Contact', blocks: [{ p: '[CO to add registered address and contact details for legal notices.]' }] },
    ],
  },
];

export const policyByHandle = (handle: string) => policies.find((p) => p.handle === handle);
