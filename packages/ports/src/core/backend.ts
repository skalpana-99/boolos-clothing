import type { Address, Collection, Deal, DeliveryOption, OrderProgress, PaymentStart, Product, ProductVariant } from '../contract.ts';

/*
 * What the commerce core needs from "the ERP side". Two implementations:
 *   - mock/backend.ts      in memory, for local work, demos and QA
 *   - storefront/backend.ts signed calls to the ERP team's storefront_connector
 * Keep this list short: every function here is one the ERP connector must offer.
 */

/** A variant as the backend knows it. `sellableQty` stays on the server; shoppers only see a band. */
export interface CatalogueVariant extends ProductVariant {
  sellableQty: number;
}

/** A catalogue row as the backend knows it. `sellableQty` stays on the server; shoppers only see a band. */
export interface CatalogueItem extends Omit<Product, 'variants'> {
  sellableQty: number;
  variants?: CatalogueVariant[];
}

/** Something that can go in a basket: a variant, or a product that has no variants. */
export interface Sellable {
  uid: string;
  product: CatalogueItem;
  variant: CatalogueVariant | null;
  priceMinor: number;
  compareAtMinor: number | null;
  purchasable: boolean;
  availability: Product['availability'];
  sellableQty: number;
  /** The chosen options in the product's option order. */
  options: { name: string; value: string }[];
}

/** Every sellable uid in the catalogue, for pricing, stock and cart lines. */
export function sellables(products: CatalogueItem[]): Map<string, Sellable> {
  const out = new Map<string, Sellable>();
  for (const p of products) {
    if (!p.variants?.length) {
      out.set(p.uid, { uid: p.uid, product: p, variant: null, priceMinor: p.priceMinor, compareAtMinor: p.compareAtMinor ?? null, purchasable: p.purchasable, availability: p.availability, sellableQty: p.sellableQty, options: [] });
      continue;
    }
    const order = (p.options ?? []).map((o) => o.name);
    for (const v of p.variants) {
      const names = [...order, ...Object.keys(v.options).filter((n) => !order.includes(n))];
      const options = names.filter((n) => v.options[n] !== undefined).map((name) => ({ name, value: v.options[name] }));
      out.set(v.uid, { uid: v.uid, product: p, variant: v, priceMinor: v.priceMinor, compareAtMinor: v.compareAtMinor ?? null, purchasable: v.purchasable, availability: v.availability, sellableQty: v.sellableQty, options });
    }
  }
  return out;
}

/** "Black / M" style label for a sellable's options. */
export const optionsLabel = (s: Pick<Sellable, 'options'>) => s.options.map((o) => o.value).join(' / ');

export interface Catalogue {
  products: CatalogueItem[];
  collections: Collection[];
  /** Promotions from the ERP. Optional so backends without deals keep working. */
  deals?: Deal[];
}

export interface QuoteRequest {
  cartId: string;
  lines: { uid: string; qty: number }[];
  fulfilment: DeliveryOption;
  currency: string;
  /** The pricing date (YYYY-MM-DD) for deals. Optional; a backend without it uses its own today. */
  today?: string;
}

export interface PricedCart {
  lines: { uid: string; qty: number; lineMinor: number }[];
  subtotalMinor: number;
  deliveryMinor: number;
  discountMinor: number;
  taxMinor: number;
  totalMinor: number;
  currency: string;
}

export interface PaymentRequest {
  /** 20 hex characters; PAYable's invoice id is at most 20 characters. */
  reference: string;
  amountMinor: number;
  currency: string;
  customer: { firstName: string; lastName: string; email: string; phone: string };
  billing: { street: string; city: string; postcode: string; country: string };
  returnUrl: string;
  description: string;
  /** When the order gives its basket back (ISO): the gateway's checkout should end by then. */
  expiresAt?: string;
}

export interface PaymentState {
  status: 'paid' | 'pending' | 'declined' | 'none';
  /** true only when the gateway's own signed notice backs the status. */
  verified: boolean;
  amountMinor: number | null;
  currency: string | null;
  transactionId: string | null;
}

export interface PlaceOrderRequest {
  /** The duplicate-safe key: placing the same orderId twice gives one ERP order. */
  orderId: string;
  number: string;
  cartId: string;
  /** displayTitle: the shop's name for the product (a CMS title), only when it has one. Kept by the shop, not sent to the ERP. */
  lines: { uid: string; qty: number; displayTitle?: string }[];
  quote: { quoteId: string; totalMinor: number; currency: string };
  /** paidOn: the day paid, YYYY-MM-DD in the shop's own calendar (the invoice date, the VAT tax point). Never a time. */
  payment: { reference: string; transactionId: string; amountMinor: number; paidOn: string };
  /** The day the order was quoted (YYYY-MM-DD, shop calendar): deals and packs are worked out as on that day. */
  today?: string;
  shopper: { email: string; phone: string; firstName: string; lastName: string };
  fulfilment: { optionId: string; kind: 'delivery' | 'pickup' };
  shipTo: { line1: string; line2: string; city: string; postcode: string; area: string } | null;
  /** The billing address (everyone gives one at checkout, DC, 4 Nov). */
  billTo?: { name?: string; line1: string; line2: string; city: string; postcode: string; area: string } | null;
  note: string;
}

/**
 * The customer record the ERP keeps (ERP Customer plus its Addresses), keyed by the site's customer id.
 * Only profile and address data: never a password hash, a lock-out, a reset token or a session.
 */
export interface CustomerUpsert {
  /** The site's customer id: the ERP's external key for this customer. */
  customerId: string;
  /** Rises with every change on the site. The ERP can ignore an upsert older than the last one it applied. */
  revision: number;
  /**
   * When the shopper made this change on the site (ISO 8601, UTC): the time of the edit, not of the send. The ERP keeps
   * whichever is later, this or a staff edit in the ERP (latest edit wins). Null for changes queued before it was kept.
   */
  editedAt: string | null;
  name: string;
  email: string;
  /** E.164. */
  phone: string;
  /** Whether the customer has confirmed this email (opened the link sent to it). Never the link or its token. */
  emailVerified: boolean;
  /** The full current address book (each with its defaultShipping / defaultBilling role) (addresses missing here were deleted on the site). */
  addresses: Address[];
}

export interface ErpBackend {
  readonly name: 'mock' | 'storefront';
  catalogue(): Promise<Catalogue>;
  deliveryOptions(): Promise<DeliveryOption[]>;
  quoteCart(req: QuoteRequest): Promise<PricedCart>;
  initiatePayment(req: PaymentRequest): Promise<PaymentStart>;
  paymentStatus(reference: string): Promise<PaymentState>;
  placeOrder(req: PlaceOrderRequest): Promise<{ erpRef: string; replay: boolean }>;
  /**
   * Create or update the ERP Customer (and its Addresses) for a site customer. Safe to repeat (keyed by customerId).
   * Optional: a backend without it gets no customer sync, and nothing is queued for it.
   */
  upsertCustomer?(input: CustomerUpsert): Promise<{ erpRef: string }>;
  /**
   * The ERP's progress for these orders (by orderId), from the shop's own copy: never a live call per page.
   * Optional: a backend without it shows no progress.
   */
  orderProgress?(orderIds: string[]): Promise<Record<string, OrderProgress>>;
}
