/*
 * Words for the cart drawer, cart page, checkout and order page, from the approved design (demo-export content/
 * global.json cart_drawer, cart.json, checkout.json). This shop has no pickup, so pickup wording is left out.
 * Moves to the CMS in the CMS step.
 */
import type { CartLine, DealNudge } from '@surge/ports';

/** Most of one line the cart accepts from the stepper (the ports contract allows more; the shop keeps 12). */
export const MAX_LINE_QTY = 12;

export const emptyLinks = [
  { label: 'Shop the sale', href: '/collections/sale' },
  { label: 'Innerwear Deals', href: '/pages/innerwear-deals' },
];

export const drawer = {
  title: 'Your cart',
  close: 'Close',
  empty: { heading: 'Your cart is empty', body: "Start with this week's Innerwear Deals, or see what's on sale." },
  items: 'Items',
  subtotal: 'Subtotal',
  note: 'Delivery chosen at checkout.',
  checkout: 'Checkout',
  viewCart: 'View cart',
};

export const cartPage = {
  title: 'Your cart',
  empty: { heading: 'Nothing here yet.', body: "Start with this week's Innerwear Deals, or see what's on sale." },
  continueShopping: { label: 'Continue shopping', href: '/pages/innerwear-deals' },
  summary: 'Summary',
  items: 'Items',
  delivery: 'Delivery',
  deliveryValue: 'Chosen at checkout',
  total: 'Total',
  checkout: 'Checkout',
  paymentNote: 'Pay by card, Koko or Mintpay. Island-wide delivery by courier.',
  beingPaid: 'This cart is being paid for.',
  backToCheckout: 'Back to checkout',
};

export const lineControls = { decrease: 'Decrease quantity', increase: 'Increase quantity', remove: 'Remove' };

/** "Add 1 more to unlock Vests · 2 for LKR 2,290". */
export const nudgeText = (n: DealNudge, money: (minor: number) => string) => ({
  lead: `Add ${n.missing} more to unlock`,
  deal: `${n.title} · ${n.quantity} for ${money(n.priceMinor)}`,
});
export const nudgeHref = (n: DealNudge) => `/pages/innerwear-deals#${encodeURIComponent(n.dealId)}`;

/** "BRAND · Colour · Size" (+ " · 3-pack"); a single item's "Single" pack is not shown. */
export const lineMeta = (l: Pick<CartLine, 'vendor' | 'options'>) =>
  [l.vendor, ...(l.options ?? []).filter((o) => !(o.name === 'Pack' && o.value === 'Single')).map((o) => o.value)].filter(Boolean).join(' · ');

export const checkout = {
  title: 'Checkout',
  guestIntro: 'Checking out as a guest.',
  signInPrompt: { before: 'Have an account?', link: 'Sign in', after: 'to use saved addresses.' },
  signedIn: (name: string) => `Signed in as ${name}.`,
  empty: { heading: 'Your cart is empty', body: 'Add something to your cart to check out.' },
  banner: 'Please check the highlighted fields.',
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
    cod: 'Cash on delivery is being set up. Please choose card, Koko or Mintpay for now.',
  },
  summary: (n: number) => `Order summary · ${n} ${n === 1 ? 'item' : 'items'}`,
  items: 'Items',
  total: 'Total',
  placeOrder: (total: string) => `Place order · ${total}`,
  reassurance: 'Prices and stock are checked again when you place your order.',
  returnsNote: 'No returns or exchanges. If an item arrives wrong or damaged, WhatsApp us within 24 hours of delivery.',
  returnsLink: { label: 'Returns policy', href: '/policies/refund-policy' },
  toPayment: 'Opening the secure payment page…',
  toPaymentButton: 'Continue to payment',
};

export const districts = [
  'Ampara', 'Anuradhapura', 'Badulla', 'Batticaloa', 'Colombo', 'Galle', 'Gampaha', 'Hambantota', 'Jaffna', 'Kalutara', 'Kandy', 'Kegalle',
  'Kilinochchi', 'Kurunegala', 'Mannar', 'Matale', 'Matara', 'Monaragala', 'Mullaitivu', 'Nuwara Eliya', 'Polonnaruwa', 'Puttalam',
  'Ratnapura', 'Trincomalee', 'Vavuniya',
];

/** Card, Koko and Mintpay all go through the PAYable payment page. Card is chosen to start with. */
export const paymentMethods = [
  { value: 'card', label: 'Card', description: 'Visa, Mastercard or Amex, processed securely by Payable.' },
  { value: 'koko', label: 'Koko', description: 'Split your payment into instalments with Koko.' },
  { value: 'mintpay', label: 'Mintpay', description: 'Split your payment into instalments with Mintpay.' },
  // Shown only when site.config commerce.payLater is on (off: DC, 4 Nov, "leave it off" until the client confirms).
  { value: 'cod', label: 'Cash on delivery', description: 'Pay the courier in cash when your order arrives.' },
] as const;
export type PaymentMethod = (typeof paymentMethods)[number]['value'];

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
