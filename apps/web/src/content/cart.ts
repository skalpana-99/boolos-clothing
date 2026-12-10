/*
 * Words for checkout and the order page, from the approved design (demo-export content/checkout.json). This shop has
 * no pickup, so pickup wording is left out. The basket panel's and basket page's words are in Strapi ("Basket words").
 */
import type { CartLine, DealNudge } from '@surge/ports';

/** Most of one line the cart accepts from the stepper (the ports contract allows more; the shop keeps 12). */
export const MAX_LINE_QTY = 12;

// The empty-checkout buttons (the basket's own are in Strapi).
export const emptyLinks = [
  { label: 'Shop the sale', href: '/collections/sale' },
  { label: 'Shop the sale', href: '/collections/sale' },
];

/** "Add 1 more to unlock Underwear · Buy 2, LKR 1,999 each". */
export const nudgeText = (n: DealNudge, money: (minor: number) => string) => ({
  lead: `Add ${n.missing} more to unlock`,
  deal: n.unitPriceMinor !== undefined
    ? `${n.title} · Buy ${n.quantity}, ${money(n.unitPriceMinor)} each`
    : `${n.title} · ${n.quantity} for ${money(n.priceMinor)}`,
});
export const nudgeHref = (n: DealNudge) => `/pages/innerwear-deals#${encodeURIComponent(n.dealId)}`;

/** "BRAND · Colour · Size" (+ " · 3-pack"); a single item's "Single" pack is not shown. */
export const lineMeta = (l: Pick<CartLine, 'vendor' | 'options'>) =>
  [l.vendor, ...(l.options ?? []).filter((o) => !(o.name === 'Pack' && o.value === 'Single')).map((o) => o.value)].filter(Boolean).join(' · ');

export const checkout = {
  title: 'Checkout',
  paymentLogos: 'Ways to pay with Payable',
  guestIntro: 'Checking out as a guest.',
  signInPrompt: { before: 'Have an account?', link: 'Sign in', after: 'to use saved addresses.' },
  signedIn: (name: string) => `Signed in as ${name}.`,
  empty: { heading: 'Your cart is empty', body: 'Add something to your cart to check out.' },
  banner: 'Please check the highlighted fields.',
  requiredNote: 'Fields marked * are required.',
  sections: { contact: 'Contact', delivery: 'Delivery', payment: 'Payment', notes: 'Order notes' },
  fields: {
    name: 'Full name',
    mobile: 'Mobile number',
    mobileHint: "We'll call or WhatsApp this number about your order.",
    email: 'Email',
    emailHint: 'For your receipt.',
    line1: 'Street address',
    line2: 'Apartment, landmark (optional)',
    city: 'Town / city',
    district: 'District',
    districtPlaceholder: 'Choose…',
    notes: 'Anything we should know? (optional)',
  },
  errors: {
    name: 'Enter your full name.',
    mobile: 'Enter a Sri Lankan mobile number, for example 077 123 4567.',
    email: 'Enter your email address, for example name@example.com.',
    line1: 'Enter the street address.',
    city: 'Enter the town or city.',
    district: 'Choose a district.',
    payment: "Choose how you'd like to pay.",
  },
  summary: (n: number) => `Order summary · ${n} ${n === 1 ? 'item' : 'items'}`,
  items: 'Items',
  total: 'Total',
  placeOrder: (total: string) => `Place order · ${total}`,
  reassurance: 'Prices and stock are checked again when you place your order.',
  returnsNote: 'You can exchange unworn items with tags within 7 days. If an item arrives wrong or damaged, WhatsApp us within 24 hours of delivery.',
  returnsLink: { label: 'Returns policy', href: '/policies/refund-policy' },
  toPayment: 'Opening the secure payment page…',
  toPaymentButton: 'Continue to payment',
};

export const districts = [
  'Ampara', 'Anuradhapura', 'Badulla', 'Batticaloa', 'Colombo', 'Galle', 'Gampaha', 'Hambantota', 'Jaffna', 'Kalutara', 'Kandy', 'Kegalle',
  'Kilinochchi', 'Kurunegala', 'Mannar', 'Matale', 'Matara', 'Monaragala', 'Mullaitivu', 'Nuwara Eliya', 'Polonnaruwa', 'Puttalam',
  'Ratnapura', 'Trincomalee', 'Vavuniya',
];

export interface PaymentMethodOption {
  value: 'payable';
  label: string;
  description: string;
  logo?: { src: string; width: number; height: number };
  logos?: readonly { name: string; src: string; width: number; height: number }[];
}

/** Card, Koko and Mintpay all go through the PAYable payment page. Card is chosen to start with. */
export const paymentMethods: readonly PaymentMethodOption[] = [
  // One method (DC, 5 Nov): Payable's payment page offers card, Koko and Mintpay, so the shopper picks there.
  {
    value: 'payable', label: 'Payable', logo: { src: '/images/payments/payable-logo.svg', width: 125, height: 29 }, description: "Pay by card, or in instalments with Koko or Mintpay, on Payable's secure payment page.",
    // Card images from payable.lk (they carry their own padding, hence the larger box); sizes are the shown size.
    logos: [
      { name: 'Visa', src: '/images/payments/visa.webp', width: 50, height: 34 },
      { name: 'Mastercard', src: '/images/payments/master.webp', width: 50, height: 34 },
      { name: 'American Express', src: '/images/payments/amex.webp', width: 50, height: 34 },
      { name: 'Koko', src: '/images/payments/koko.png', width: 66, height: 24 },
      { name: 'Mintpay', src: '/images/payments/mintpay.webp', width: 90, height: 24 },
    ],
  },
];
export type PaymentMethod = PaymentMethodOption['value'];

// The status, tracking and next-step words are in lib/order-copy.ts (edited in Strapi, "Order page words").
export const orderPage = {
  items: 'Items',
  discount: 'Deal savings',
  total: 'Total',
  help: 'Questions about your order?',
  whatsapp: 'WhatsApp us',
  keepShopping: 'Keep shopping',
  tryAgain: 'Back to cart',
  // A guest order put on an account with no password yet (DN-16). Stand-ins, client to confirm (not in the design).
  accountNote: "We've made an account for you. Check your email to set your password.",
  devSetupLink: 'Demo shop: no email is sent. Open your setup link:',
  devSetupLinkOpen: 'Set your password',
};
