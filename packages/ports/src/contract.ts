import { z } from 'zod';

/*
 * THE PORTS CONTRACT
 *
 * These are the only shop functions the website may use. Nothing else in the site talks to the ERP.
 * The same contract is filled by two adapters:
 *   - mock:      everything in memory, a fake PAYable SDK. For local work, demos and QA.
 *   - connector: the site's own commerce core plus signed calls to the Surge Cloud ERP connector.
 *
 * Rules every adapter keeps (taken from Dose of Island's working shop):
 *   - Money is whole minor units (cents) plus a currency code. Never floats.
 *   - A shopper is identified by a session id the website keeps in a signed cookie. Shopper credentials never reach the ERP.
 *   - quoteCheckout holds stock for HOLD_MINUTES and returns a quote valid for QUOTE_MINUTES.
 *   - A payment counts only when the ERP (or the mock gateway) confirms it. The return page proves nothing.
 *   - One order per cart. Placing the order in the ERP is safe to repeat (keyed by the order id).
 *   - Errors are PortsError with a stable `reason` code the site can show a friendly message for.
 */

export const LIMITS = {
  MAX_LINES: 50,
  MAX_QTY_PER_LINE: 99,
  HOLD_MINUTES: 12,
  QUOTE_MINUTES: 15,
  SIGN_IN_CODE_MINUTES: 10,
  SIGN_IN_CODE_TRIES: 5,
  /** Wrong passwords in a row before password sign-in for that account (or login) is locked. */
  PASSWORD_TRIES: 5,
  PASSWORD_LOCK_MINUTES: 15,
  PASSWORD_MIN_LENGTH: 8,
  PASSWORD_RESET_MINUTES: 30,
  /** How long an email confirmation link works. */
  EMAIL_VERIFY_HOURS: 24,
  /** Confirmation emails one account gets per hour (sign-up, email change and "send the link again" together). */
  EMAIL_VERIFY_SENDS_PER_HOUR: 3,
  /** Wrong mobile numbers for one order number before lookups of that number stop answering for a while. */
  TRACK_TRIES: 5,
  TRACK_LOCK_MINUTES: 60,
  /** Saved addresses one customer can keep. */
  MAX_ADDRESSES: 10,
  /**
   * How long an account setup link works (the one link a guest's new account gets with its first order, DN-16).
   * DC, 3 Nov: single use, 7 days.
   */
  ACCOUNT_SETUP_HOURS: 168,
  /**
   * Link emails (sign-up, confirmation, reset, setup) one IP address can ask for per hour, when the site passes the
   * shopper's IP. High enough for many shoppers behind one mobile carrier address.
   */
  LINK_EMAILS_PER_IP_PER_HOUR: 30,
} as const;

/**
 * Password sign-in with the MOBILE number (as well as the email). Off for now (DC, DN-15): password sign-in is by
 * email only; a mobile typed as the login gets the same 'login_invalid' as a wrong password (no hint), and reset
 * requests by mobile answer 'sent' without mailing. The mobile is still asked at sign-up, stored (E.164) and unique.
 * Turn it back on here (or per shop with the `mobileSignIn` option of createCommerce).
 */
export const MOBILE_SIGN_IN = false;

// ---------------------------------------------------------------------------------------------
// Shapes the site receives
// ---------------------------------------------------------------------------------------------

export type Availability = 'in_stock' | 'low' | 'out' | 'preorder';

export interface ProductImage {
  url: string;
  alt: string;
}

/** One value of an option, e.g. "Black" with its swatch colour, or "M". */
export interface ProductOptionValue {
  value: string;
  /** A CSS colour for colour swatches. */
  swatch?: string | null;
}

/** A choice the shopper makes on the product page, e.g. Colour, Size or Pack. Listed in display order. */
export interface ProductOption {
  name: string;
  values: ProductOptionValue[];
}

/** One sellable combination of options (an ERP item). Its uid is what goes in the cart and to the ERP. */
export interface ProductVariant {
  uid: string;
  sku: string;
  /** Option name -> value, e.g. { Colour: 'Black', Size: 'M', Pack: 'Single' }. */
  options: Record<string, string>;
  /** Units in this variant (a 3-pack is 3). */
  packSize?: number;
  priceMinor: number;
  compareAtMinor: number | null;
  availability: Availability;
  purchasable: boolean;
}

export interface Product {
  /** The ERP's id for the listing (`storefront_uid`). Joins catalogue, CMS content, cart lines and orders. */
  uid: string;
  /** Used in the URL: /products/<handle>. */
  handle: string;
  title: string;
  summary: string;
  /** The lowest price (of the variants, when there are any). */
  priceMinor: number;
  compareAtMinor: number | null;
  currency: string;
  /** Shoppers are told a band, never a stock number. */
  availability: Availability;
  purchasable: boolean;
  images: ProductImage[];
  collections: string[];
  /** Brand. */
  vendor?: string | null;
  /** Kind of product, e.g. "vests". Used for filters. */
  productType?: string | null;
  /** When it was first listed (ISO date). Used for "newest" sorting. */
  listedAt?: string | null;
  /** Free labels for filtering, e.g. "men" or "women". */
  tags?: string[];
  /**
   * The name of an ERP promotion running for this product today (connector `deal_labels`, a Pricing Rule or
   * Promotional Scheme), e.g. "2 FOR LKR 2,290", for a badge. Only when the site turns it on (erp.dealLabels);
   * `validTo` is its last day (YYYY-MM-DD) when the ERP gives one, and the shop hides it after that day.
   */
  dealLabel?: { text: string; validTo: string | null } | null;
  /** Options and variants, for products sold in sizes, colours or packs. Absent for single-item products. */
  options?: ProductOption[];
  variants?: ProductVariant[];
}

export interface Collection {
  handle: string;
  title: string;
  description: string;
  productUids: string[];
}

/**
 * One quantity tier of a bundle deal (e.g. "Buy 2, LKR 1,750 each" or "Buy 2 or more, LKR 1,999 each").
 */
export interface DealTier {
  /** Minimum units in the basket to unlock this tier. */
  quantity: number;
  /** Price per unit in minor units when this tier applies. */
  unitPriceMinor: number;
  /** Optional display headline for this specific tier (e.g. "Buy 3, LKR 1,690 each"). */
  headline?: string;
}

/**
 * A promotion set up on the ERP side. `bundle`: either fixed groups of `quantity` units for `priceMinor`
 * (e.g. any 2 vests for LKR 2,290) or per-unit `tiers` ("Buy 2 or more, LKR 1,999 each", or Vests 2/3/5 tiers).
 * `pack`: the saving is already in the listed products' prices.
 */
export interface Deal {
  id: string;
  kind: 'bundle' | 'pack';
  title: string;
  headline: string;
  description: string;
  quantity: number | null;
  priceMinor: number | null;
  /**
   * Quantity-based per-unit pricing tiers. When present on a bundle deal, the highest tier whose `quantity` is
   * reached sets the per-unit price for every eligible unit in the basket. Absent on fixed-size bundles and packs.
   */
  tiers?: DealTier[];
  productUids: string[];
  /** ISO dates; null = open-ended. */
  validFrom: string | null;
  validTo: string | null;
}

/** What a product listing asks for. Filters combine with AND across kinds and OR within one kind. */
export interface BrowseQuery {
  collection?: string;
  /** Search words, matched as whole words against name, brand and product type. */
  q?: string;
  /** Other names a product is shown under (by product uid, e.g. a CMS title), matched by `q` as well as its own name. */
  alsoNames?: Record<string, string>;
  size?: string[];
  colour?: string[];
  vendor?: string[];
  productType?: string[];
  tags?: string[];
  /** Price band in minor units, on the product's lowest price. */
  minPriceMinor?: number;
  maxPriceMinor?: number;
  /** Only products reduced by at least this many percent. */
  minDiscountPercent?: number;
  /** Only reduced products (with a compare-at price). */
  onSale?: boolean;
  /** Only products that can be bought now (sold-out ones hidden). */
  inStock?: boolean;
  /** `newest` (default) by listing date; sold-out products always come last. */
  sort?: 'newest' | 'price-asc' | 'price-desc' | 'discount';
  limit?: number;
}

/** The values a listing can be filtered by, taken from the products before filters are applied. */
export interface Facets {
  sizes: string[];
  colours: ProductOptionValue[];
  vendors: string[];
  productTypes: { value: string; count: number }[];
  tags: string[];
}

export interface BrowseResult {
  products: Product[];
  total: number;
  facets: Facets;
}

export interface CartLine {
  lineId: string;
  /** What was bought: the variant's uid, or the product's uid when it has no variants. */
  uid: string;
  /** The product's uid (same as `uid` when the product has no variants). */
  productUid?: string;
  handle: string;
  title: string;
  /** The chosen options in display order, e.g. Colour: Black, Size: M. Empty for single-item products. */
  options?: { name: string; value: string }[];
  vendor?: string | null;
  qty: number;
  unitMinor: number;
  lineMinor: number;
  image: ProductImage | null;
}

/** A multi-buy saving on the basket, one per deal that applies. */
export interface CartDiscount {
  dealId: string;
  /** deal.title + ' · ' + deal.headline, e.g. "Vests · Buy 2 for LKR 2,290". */
  title: string;
  amountMinor: number;
}

/** "Add 1 more to unlock Vests · Buy 3, LKR 1,690 each": a bundle deal short of the next bundle or tier. */
export interface DealNudge {
  dealId: string;
  /** The deal's title, e.g. "Vests". */
  title: string;
  /** Units in one bundle (or target tier quantity). */
  quantity: number;
  /** The bundle's price (for tiered deals: quantity * unitPriceMinor). */
  priceMinor: number;
  /** Per-unit deal price when this nudge targets a per-unit tier. */
  unitPriceMinor?: number;
  /** Units still needed for the next bundle or tier. */
  missing: number;
}

export interface Cart {
  id: string;
  lines: CartLine[];
  itemCount: number;
  /** Full prices, before deals. */
  subtotalMinor: number;
  currency: string;
  /** false once an order has been started from this cart; the site then starts a new cart. */
  editable: boolean;
  /** Multi-buy savings (worked out on the server). Absent or empty when no deal applies. */
  discounts?: CartDiscount[];
  /** Sum of `discounts`. */
  discountMinor?: number;
  /** subtotalMinor - discountMinor. Delivery is added at checkout. */
  totalMinor?: number;
  /** Deals one or more units short of the next bundle. */
  nudges?: DealNudge[];
}

export interface DeliveryOption {
  id: string;
  kind: 'delivery' | 'pickup';
  label: string;
  feeMinor: number;
  /** Working days, when known. */
  etaDays: number | null;
  /** For delivery: the districts (or areas) this option covers. Empty = everywhere. */
  areas: string[];
}

const postalAddress = z.strictObject({
  line1: z.string().trim().min(1).max(200),
  line2: z.string().trim().max(200).default(''),
  city: z.string().trim().min(1).max(100),
  postcode: z.string().trim().max(20).default(''),
  area: z.string().trim().max(100).default(''),
});
export const contactSchema = z.strictObject({
  email: z.email().max(254),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  /** E.164, for example +94771234567. */
  phone: z.string().regex(/^\+[1-9]\d{6,14}$/, 'phone must be in international form, like +94771234567'),
  /** The delivery (shipping) address. Needed for delivery only (quoteCheckout: 'address_missing', field 'shipping'). */
  address: postalAddress.optional(),
  /**
   * The billing address. Everyone must give one (quoteCheckout: 'address_missing', field 'billing'; guests too, DC,
   * 4 Nov).
   */
  billingAddress: postalAddress.extend({ name: z.string().trim().min(1).max(100).optional() }).optional(),
  note: z.string().trim().max(500).default(''),
});
export type Contact = z.infer<typeof contactSchema>;

export interface QuoteLine {
  uid: string;
  /** The name shoppers see (the shop's display name when there is one, with the chosen options). */
  title: string;
  /** The product's display name from the shop (a CMS title), only when it differs from the ERP's: sent to the ERP. */
  displayTitle?: string;
  qty: number;
  lineMinor: number;
}

export interface Quote {
  quoteId: string;
  cartId: string;
  lines: QuoteLine[];
  subtotalMinor: number;
  deliveryMinor: number;
  discountMinor: number;
  /** Tax included in the total (prices are tax-inclusive). Shown for information. */
  taxMinor: number;
  totalMinor: number;
  currency: string;
  fulfilment: DeliveryOption;
  expiresAt: string;
  holdExpiresAt: string;
}

/** How the checkout page starts the payment. */
export type PaymentStart =
  /** Load the gateway's script, then call window[fn](payload). PAYable works this way. */
  | { kind: 'sdk'; sdkUrl: string; fn: string; payload: Record<string, string> }
  /** Send the browser to this address. */
  | { kind: 'redirect'; url: string };

export type OrderStatus =
  | 'awaiting_payment'
  | 'paid' // payment confirmed, being placed in the ERP
  | 'confirmed' // placed in the ERP
  | 'declined'
  | 'expired'
  | 'needs_review';

/** Where the ERP has got to with an order after it was placed, in the order the ERP decides it (lifecycle.py). */
export type OrderProgressState = 'placed' | 'shipped' | 'delivered' | 'cancelled' | 'returned' | 'refunded';

/** What the ERP says about a placed order. Read-only for the shop; shown on the order page and in tracking. */
export interface OrderProgress {
  state: OrderProgressState;
  /** ISO times, null until they happen. `deliveredAt` is when the customer had the goods (staff record it). */
  shippedAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  returnedAt: string | null;
  refundedAt: string | null;
  /** One entry per parcel that left: the courier and its tracking number, either may be unknown. */
  tracking: { courier: string | null; number: string | null }[];
  /** Pay later (cash on delivery, bank deposit) only: whether the money is in. Absent for card orders. */
  payment?: { state: 'unpaid' | 'part_paid' | 'paid'; paidMinor: number; dueMinor: number; paidAt: string | null };
  /** When the shop last heard this from the ERP. */
  asOf: string;
}

export interface Order {
  orderId: string;
  /** Friendly number shown to shoppers, for example TST-10001. */
  number: string;
  status: OrderStatus;
  lines: QuoteLine[];
  /** From the quote the order was paid on. Optional: orders started before these were kept do not have them. */
  subtotalMinor?: number;
  discountMinor?: number;
  deliveryMinor?: number;
  totalMinor: number;
  currency: string;
  fulfilment: DeliveryOption;
  email: string;
  createdAt: string;
  updatedAt: string;
  /** The ERP's progress once the order is placed there (shipped, delivered, tracking numbers). Absent until it has some. */
  progress?: OrderProgress;
  /**
   * Guest orders (DN-16): true when this order made a new account that still has no password, so the order page can
   * say "check your email to set your password". Only filled in by getOrderStatus.
   */
  accountSetupPending?: boolean;
}

export interface StartedPayment {
  order: Order;
  /** Lets a guest open their order page. Put it in the order link and keep it secret. */
  accessToken: string;
  payment: PaymentStart;
}

export interface Customer {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  /** Full name as typed at sign-up (password accounts). */
  name?: string | null;
  /** Mobile number in E.164 form, e.g. +94771234567 (password accounts). */
  phone?: string | null;
  /**
   * The email is confirmed (the shopper opened the link sent to it, or signed in with an emailed code). A new email
   * starts unconfirmed again. An unconfirmed account can sign in (to see the reminder and send the link again) but
   * cannot check out ('email_unverified', DN-15).
   */
  emailVerified: boolean;
}

/**
 * What register gives back: always 'check_email', whether or not the email already had an account (nothing tells the
 * two apart). Nobody is signed in yet: the link in the email does that.
 */
export type RegisterResult = {
  status: 'check_email';
  /** Only the mock adapter fills this in (the link that was emailed), so a dev can go on without a mailbox. */
  devLink?: string;
};

export type VerificationSentResult = {
  /** 'sent': a new link is on its way. 'already_verified': nothing to do. */
  status: 'sent' | 'already_verified';
  /** Only the mock adapter fills this in. */
  devLink?: string;
};

/** A saved delivery address on a customer's account. Synced to the ERP Customer's addresses. */
export interface Address {
  id: string;
  /** The shopper's own name for it, e.g. "Home" or "Office". */
  label?: string | null;
  /** Who receives the parcel. */
  name: string;
  line1: string;
  /** Apartment, landmark. Empty when none. */
  line2: string;
  city: string;
  /** Sri Lankan district (or the country's area). */
  district: string;
  /** The recipient's mobile in E.164, e.g. +94771234567. */
  phone: string;
  /**
   * The default shipping (delivery) address: checkout fills it in first. A customer with addresses always has exactly
   * one. Same as `defaultShipping` (kept for older callers).
   */
  isDefault: boolean;
  /** The default shipping address (exactly one when there are addresses). */
  defaultShipping: boolean;
  /** The default billing address (exactly one when there are addresses; may be the same address as shipping). */
  defaultBilling: boolean;
}

/** What flushCustomerSync did. */
export interface CustomerSyncResult {
  /** Customers whose changes were sent to the ERP in this run. */
  attempted: number;
  delivered: number;
  /** Still waiting (the ERP failed; tried again later with a growing wait). */
  failed: number;
}

export type PasswordResetResult = {
  /** Always 'sent', whether or not an account exists (no account enumeration). */
  status: 'sent';
  /** Only the mock adapter fills this in (and only when an account exists), so a dev can reset without email. */
  devLink?: string;
};

export type SignInResult =
  | { status: 'code_sent'; email: string; /** Only the mock adapter fills this in, so a dev can sign in without email. */ devCode?: string }
  | { status: 'signed_in'; customer: Customer };

// ---------------------------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------------------------

/** Every cart, checkout and account call carries the shopper's session id (from the site's signed cookie). */
export interface ShopperContext {
  sessionId: string;
  /** The shopper's IP address, when the site knows it: limits link emails per IP (LIMITS.LINK_EMAILS_PER_IP_PER_HOUR). */
  ip?: string;
}

export const addToCartSchema = z.strictObject({
  handle: z.string().min(1).max(200),
  qty: z.coerce.number().int().min(1).max(LIMITS.MAX_QTY_PER_LINE),
  /** The variant's uid. Required for products with variants; refused for products without. */
  variant: z.string().trim().min(1).max(100).optional(),
});
export const updateCartSchema = z.strictObject({
  lineId: z.string().min(1),
  qty: z.coerce.number().int().min(0).max(LIMITS.MAX_QTY_PER_LINE),
});
export const fulfilmentSchema = z.strictObject({
  optionId: z.string().min(1),
});
export const startPaymentSchema = z.strictObject({
  quoteId: z.string().min(1),
  /** Where the gateway sends the shopper back to (an https address in staging/live). */
  returnUrl: z.url(),
});
export const trackOrderSchema = z.strictObject({
  number: z.string().trim().min(3).max(30),
  /** The mobile number used at checkout, in any accepted form (077 123 4567, +94771234567). */
  mobile: z.string().trim().min(7).max(20),
});
export const signInSchema = z.discriminatedUnion('method', [
  z.strictObject({
    method: z.literal('email-code'),
    email: z.email().max(254),
    code: z.string().regex(/^\d{6}$/).optional(),
  }),
  z.strictObject({
    method: z.literal('password'),
    /** Email, or mobile number in local (077 123 4567) or international (+94771234567) form. */
    login: z.string().trim().min(1).max(254),
    password: z.string().min(1).max(200),
  }),
]);
const passwordField = z.string().min(LIMITS.PASSWORD_MIN_LENGTH, `at least ${LIMITS.PASSWORD_MIN_LENGTH} characters`).max(200);
const personName = z.string().trim().min(1).max(100);
export const registerSchema = z
  .strictObject({
    firstName: personName,
    lastName: personName,
    email: z.email().max(254),
    /** Local (077 123 4567) or international (+94771234567). Stored in E.164. The mobile is not checked by a code. */
    mobile: z.string().trim().min(1).max(30),
    password: passwordField,
    /** Must equal `password` (else invalid_input with field 'confirmPassword'). */
    confirmPassword: z.string().max(200),
    /**
     * The sign-up consent tick: `accepted` must be true (else invalid_input with field 'consent'); `version` names the
     * wording the shopper saw (e.g. '2026-11-02'). Stored with the time it was given.
     */
    consent: z.strictObject({ accepted: z.literal(true), version: z.string().trim().min(1).max(40) }),
  })
  .refine((v) => v.confirmPassword === v.password, { path: ['confirmPassword'], message: 'does not match the password' });
export const updateProfileSchema = z
  .strictObject({
    /** The full name in one field (split at the first space). Or give firstName and lastName instead. */
    name: personName.optional(),
    firstName: personName.optional(),
    lastName: personName.optional(),
    email: z.email().max(254),
    /** Local (077 123 4567) or international (+94771234567). Stored in E.164. */
    mobile: z.string().trim().min(1).max(30),
    /** Needed only when the email or the mobile changes (both are sign-in details). */
    currentPassword: z.string().max(200).optional(),
  })
  .refine((v) => (v.firstName !== undefined && v.lastName !== undefined) || (v.name !== undefined && v.firstName === undefined && v.lastName === undefined), {
    path: ['firstName'],
    message: 'give firstName and lastName, or name',
  });
export const changePasswordSchema = z.strictObject({
  currentPassword: z.string().min(1).max(200),
  newPassword: passwordField,
});
export const addressSchema = z.strictObject({
  /** Leave out to add a new address; give an id to change that one. */
  id: z.string().trim().min(1).max(64).optional(),
  label: z.string().trim().max(40).nullish(),
  name: z.string().trim().min(1).max(100),
  line1: z.string().trim().min(1).max(200),
  line2: z.string().trim().max(200).default(''),
  city: z.string().trim().min(1).max(100),
  district: z.string().trim().min(1).max(100),
  /** Local (077 123 4567) or international (+94771234567). Stored in E.164. */
  phone: z.string().trim().min(1).max(30),
  /** true makes this the default for both shipping and billing (the first address is always the default for both). */
  isDefault: z.boolean().optional(),
  /** true makes this the default shipping address. */
  defaultShipping: z.boolean().optional(),
  /** true makes this the default billing address. */
  defaultBilling: z.boolean().optional(),
});
export const addressRoleSchema = z.enum(['shipping', 'billing', 'both']);
export const passwordResetRequestSchema = z.strictObject({
  login: z.string().trim().min(1).max(254),
});
export const resetPasswordSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'token: not a reset token'),
  password: passwordField,
});
export const verifyEmailSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'token: not a confirmation token'),
  /** The account's password: needed unless this browser is already signed in to the account. */
  password: z.string().min(1).max(1000).optional(),
});
export const setupAccountSchema = z
  .strictObject({
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'token: not a setup token'),
    password: passwordField,
    /** Must equal `password` (else invalid_input with field 'confirmPassword'). */
    confirmPassword: z.string().max(200),
    /** The same consent tick as sign-up (else invalid_input with field 'consent'). */
    consent: z.strictObject({ accepted: z.literal(true), version: z.string().trim().min(1).max(40) }),
  })
  .refine((v) => v.confirmPassword === v.password, { path: ['confirmPassword'], message: 'does not match the password' });

/** Calling codes for the countries the shops sell in (ISO 3166 alpha-3 -> code). */
const CALLING_CODES: Record<string, string> = { LKA: '94' };

/**
 * A mobile number in E.164 (+94771234567), or null when it cannot be one. Accepts the local form ("077 123 4567"),
 * the national number without the 0 ("771234567"), "0094..." and "+94 77 ...". Spaces, dashes, dots and brackets are ignored.
 */
export function normalizeMobile(raw: string, country = 'LKA'): string | null {
  let d = String(raw ?? '').trim().replace(/[\s().-]/g, '');
  if (d.startsWith('00')) d = `+${d.slice(2)}`;
  const cc = CALLING_CODES[country];
  if (!d.startsWith('+') && cc) {
    if (/^0\d{9}$/.test(d)) d = `+${cc}${d.slice(1)}`;
    else if (d.length === cc.length + 9 && d.startsWith(cc) && /^\d+$/.test(d)) d = `+${d}`;
    else if (/^[1-9]\d{8}$/.test(d)) d = `+${cc}${d}`;
  }
  if (!/^\+[1-9]\d{6,14}$/.test(d)) return null;
  if (cc === '94' && d.startsWith('+94') && d.length !== 12) return null; // Sri Lankan numbers: +94 and 9 digits
  return d;
}

// ---------------------------------------------------------------------------------------------
// The contract
// ---------------------------------------------------------------------------------------------

export interface Ports {
  readonly adapter: 'mock' | 'connector';

  // Catalogue
  getProducts(opts?: { collection?: string; limit?: number }): Promise<Product[]>;
  getProduct(handle: string): Promise<Product | null>;
  getCollections(): Promise<Collection[]>;
  getCollection(handle: string): Promise<Collection | null>;
  /** Search, filter and sort products, with the filter values for the listing. */
  browse(query: BrowseQuery): Promise<BrowseResult>;
  /** Deals running today. */
  getDeals(): Promise<Deal[]>;

  // Cart
  getCart(ctx: ShopperContext): Promise<Cart>;
  addToCart(ctx: ShopperContext, input: z.input<typeof addToCartSchema>): Promise<Cart>;
  /** qty 0 removes the line. */
  updateCart(ctx: ShopperContext, input: z.input<typeof updateCartSchema>): Promise<Cart>;
  removeFromCart(ctx: ShopperContext, lineId: string): Promise<Cart>;

  // Checkout
  getDeliveryOptions(ctx: ShopperContext): Promise<DeliveryOption[]>;
  getContact(ctx: ShopperContext): Promise<Contact | null>;
  setContact(ctx: ShopperContext, contact: z.input<typeof contactSchema>): Promise<Contact>;
  setFulfilment(ctx: ShopperContext, input: z.input<typeof fulfilmentSchema>): Promise<DeliveryOption>;
  /**
   * Holds stock and prices the cart. Needs contact and fulfilment set first. A signed-in customer also needs a
   * confirmed email ('email_unverified'), a default billing and shipping address on the account and a billing address
   * on the contact ('address_missing', field 'billing' or 'shipping'). Guests need the billing address only.
   */
  quoteCheckout(ctx: ShopperContext): Promise<Quote>;
  /** Creates the order (awaiting payment) and returns how to start the payment. */
  startPayment(ctx: ShopperContext, input: z.input<typeof startPaymentSchema>): Promise<StartedPayment>;
  /** Asks the ERP/gateway for the truth, settles a confirmed payment, and returns the order. */
  getOrderStatus(orderId: string, access: { accessToken?: string; ctx?: ShopperContext }): Promise<Order>;

  // Customer
  /** email-code: with no code, sends a code; with a code, signs in. password: signs in with email or mobile + password. */
  signIn(ctx: ShopperContext, input: z.input<typeof signInSchema>): Promise<SignInResult>;
  signOut(ctx: ShopperContext): Promise<void>;
  getCustomer(ctx: ShopperContext): Promise<Customer | null>;
  /** The signed-in customer's recent orders, newest first (empty when signed out). */
  getMyOrders(ctx: ShopperContext, opts?: { limit?: number }): Promise<Order[]>;
  /**
   * A guest looks up an order by its number and the mobile number used at checkout. Unknown number and wrong mobile
   * give the same answer. Limited per session. Returns the order and a link token to open its page.
   */
  trackOrder(ctx: ShopperContext, input: z.input<typeof trackOrderSchema>): Promise<{ order: Order; accessToken: string }>;
  /**
   * Password shops: sign up. Always answers 'check_email' and signs nobody in, so it never tells whether the email has
   * an account. A new email: the account is made (consent version and time kept; the mobile left empty when another
   * account has it) and a link to confirm the email is sent (`<siteOrigin>/account/verify?token=…`, 24 hours, single
   * use), which also signs in. An email that already has an account: that inbox gets a link to set a password instead
   * (a setup link when the account has none yet, a reset link when it has one), capped like reset emails; the password
   * typed here is not used. Limited per session and per IP ('too_many_tries').
   */
  register(ctx: ShopperContext, input: z.input<typeof registerSchema>): Promise<RegisterResult>;
  /**
   * Confirm an email with the token from its link. Only the account's owner can: this browser is already signed in to
   * the account, or `password` is the account's password (then this browser is signed in too; wrong tries count toward
   * the usual lock). Otherwise 'forbidden' with field 'password' and nothing changes: someone who signed up with
   * another person's email can't get it confirmed by that person clicking the link. Unknown, used, expired, or made
   * for an email the account no longer has: 'token_invalid'.
   */
  verifyEmail(ctx: ShopperContext, input: z.input<typeof verifyEmailSchema>): Promise<Customer>;
  /**
   * The signed-in customer: email a new confirmation link (older ones keep working until they run out). At most
   * LIMITS.EMAIL_VERIFY_SENDS_PER_HOUR an hour per account ('too_many_tries'). 'forbidden' when signed out.
   */
  resendVerification(ctx: ShopperContext): Promise<VerificationSentResult>;
  /**
   * Password shops: email a single-use reset link when the email or mobile has an account. Always answers 'sent'.
   * An account with no password yet (made by a guest order, DN-16) gets an account setup link instead: this is how a
   * guest whose first link ran out or was lost gets in. At most 3 link emails an hour per account; limited per session
   * and per IP.
   */
  requestPasswordReset(ctx: ShopperContext, input: z.input<typeof passwordResetRequestSchema>): Promise<PasswordResetResult>;
  /**
   * Password shops: set a new password with a reset link's token and sign this session in. The token works once.
   * Other sessions already signed in to the account stay signed in.
   */
  resetPassword(ctx: ShopperContext, input: z.input<typeof resetPasswordSchema>): Promise<Customer>;
  /**
   * Password shops (DN-16): finish an account a guest order made, with the token from its setup link (sent once, with
   * the first order; later by "forgot password" or sign-up) (`<siteOrigin>/account/setup?token=…`, single use,
   * LIMITS.ACCOUNT_SETUP_HOURS). Sets the password, confirms the email
   * (the link proves it), keeps the consent, ends the account's other setup links, signs this session in and every
   * other session of the account out. Unknown, used, expired or for an account that has a password: 'token_invalid'.
   * Limited per session ('too_many_tries').
   */
  setupAccount(ctx: ShopperContext, input: z.input<typeof setupAccountSchema>): Promise<Customer>;

  // Profile and saved addresses (signed-in customers; 'forbidden' when signed out). Every change is saved here first and
  // then sent to the ERP Customer (see flushCustomerSync); the shopper never waits on, or fails because of, the ERP.
  /**
   * Change name, email and mobile. The name can always change. A new email or mobile (both sign-in details) needs
   * `currentPassword` (wrong: 'login_invalid', counting toward the lock) and must not belong to another account
   * ('account_exists' with `field`). A new email starts unconfirmed and gets a new confirmation link.
   */
  updateProfile(ctx: ShopperContext, input: z.input<typeof updateProfileSchema>): Promise<Customer>;
  /** Password shops: set a new password after checking the current one. Older reset links stop working. */
  changePassword(ctx: ShopperContext, input: z.input<typeof changePasswordSchema>): Promise<void>;
  /** The signed-in customer's addresses, the default first. */
  listAddresses(ctx: ShopperContext): Promise<Address[]>;
  /** Add an address (no id) or change one (with its id). At most LIMITS.MAX_ADDRESSES. */
  saveAddress(ctx: ShopperContext, input: z.input<typeof addressSchema>): Promise<Address>;
  /** Remove one of the customer's addresses. Removing the default makes the oldest other address the default. */
  deleteAddress(ctx: ShopperContext, id: string): Promise<void>;
  /** Make an address the default for `role` ('both' when left out). */
  setDefaultAddress(ctx: ShopperContext, id: string, role?: z.input<typeof addressRoleSchema>): Promise<void>;
  /**
   * Send queued customer changes to the ERP (the ones that failed before and are due again). Account actions already
   * try right away; this is for the site's worker. Never throws for an ERP failure.
   */
  flushCustomerSync(opts?: { limit?: number }): Promise<CustomerSyncResult>;
  /**
   * The background order check, for the site's worker to call about every 30 seconds (ports runs no timer itself).
   * Brings every unfinished order up to date as its order page would: awaiting_payment (paid, declined or expired),
   * paid (placed in the ERP), and declined or expired orders under 48 hours old (a late payment goes to review).
   * One order at a time, each under its order lock; a call while a run is going gets that run. Never throws for one
   * order's failure. `checked`: how many orders it looked at.
   */
  settlePending(): Promise<{ checked: number }>;
}

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

export type PortsReason =
  | 'invalid_input'
  | 'not_found'
  | 'not_purchasable'
  | 'cart_full'
  | 'cart_closed'
  | 'cart_empty'
  | 'contact_missing'
  | 'fulfilment_missing'
  | 'out_of_stock'
  | 'quote_expired'
  | 'quote_mismatch'
  | 'payment_declined'
  | 'forbidden'
  | 'sign_in_disabled'
  | 'code_invalid'
  | 'too_many_tries'
  /** Password sign-in: unknown email/mobile or wrong password (one message for both). */
  | 'login_invalid'
  /** Sign-up: the email or mobile already belongs to an account (`field` says which). */
  | 'account_exists'
  /** Password reset or email confirmation: the link is unknown, used or out of date. */
  | 'token_invalid'
  /** Saved addresses: the customer already has LIMITS.MAX_ADDRESSES. */
  | 'address_book_full'
  /** Checkout: the signed-in customer has not confirmed their email yet (they can still sign in and resend the link). */
  | 'email_unverified'
  /** Checkout: the signed-in customer has no billing or shipping address yet (`field`: 'billing' or 'shipping'). */
  | 'address_missing'
  | 'erp_unreachable'
  | 'erp_refused';

export class PortsError extends Error {
  readonly reason: PortsReason;
  /** HTTP status the site should answer with. */
  readonly status: number;
  /** The input field the error is about, when there is one (e.g. 'mobile'), so a form can show it inline. */
  readonly field?: string;
  constructor(reason: PortsReason, message: string, status = 400, field?: string) {
    super(message);
    this.name = 'PortsError';
    this.reason = reason;
    this.status = status;
    if (field) this.field = field;
  }
}

/** Parse input with a zod schema, turning a failure into PortsError('invalid_input'). */
export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const msg = result.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
    const first = result.error.issues[0]?.path[0];
    throw new PortsError('invalid_input', msg, 422, typeof first === 'string' ? first : undefined);
  }
  return result.data;
}
