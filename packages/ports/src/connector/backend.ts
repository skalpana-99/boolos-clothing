import { PortsError } from '../contract.ts';
import type { Catalogue, CatalogueItem, ErpBackend } from '../core/backend.ts';
import { loadSigningKeys, METHOD_SCOPES, signEnvelope, type Scope, type SigningKey } from './envelope.ts';

/*
 * The real ERP backend: signed server-to-server calls to the Surge Cloud ERP connector app
 * (connector/surge_site_connector). Runs only on the website's server; the browser never sees keys or the ERP.
 */

export interface ConnectorOptions {
  /** e.g. https://acme.erp.surge.example (the merchant's ERPNext site). */
  baseUrl: string;
  /** The ERP site name the envelope is bound to (usually the host name). */
  site: string;
  merchant: string;
  channel: string;
  /** ERPNext API key/secret of the connector's least-privilege user. */
  apiKey: string;
  apiSecret: string;
  /** JSON, see loadSigningKeys. */
  signingKeys: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
  /** Origins the ERP may point the shopper's browser at (payment SDK script, payment page). Anything else is refused. */
  allowedPaymentOrigins: string[];
}

const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;

type Answer = { ok: true; body: unknown } | { ok: false; reason: string; message: string };

export function createConnectorBackend(o: ConnectorOptions): ErpBackend {
  const base = new URL(o.baseUrl);
  if (base.protocol !== 'https:' && !LOCAL.test(base.origin)) throw new Error('ERP_BASE_URL must use https (only a local test address may use http)');
  const keys: Record<Scope, SigningKey> = loadSigningKeys(o.signingKeys, o.merchant);
  const allowed = new Set(o.allowedPaymentOrigins.map((x) => new URL(x).origin));
  /** Only send the shopper's browser to a payment origin we trust; a broken or hijacked ERP answer can't inject script. */
  const trusted = (url: string) => {
    try {
      return allowed.has(new URL(url).origin);
    } catch {
      return false;
    }
  };
  const doFetch = o.fetch ?? fetch;
  const url = `${o.baseUrl.replace(/\/+$/, '')}/api/method/surge_site_connector.api.call`;

  async function call<T>(method: string, body: Record<string, unknown> = {}): Promise<T> {
    const scope = METHOD_SCOPES[method];
    const envelope = signEnvelope(keys[scope], { site: o.site, merchant: o.merchant, method, body });
    let res: Response;
    try {
      res = await doFetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `token ${o.apiKey}:${o.apiSecret}` },
        body: JSON.stringify({ envelope }),
        signal: AbortSignal.timeout(o.timeoutMs ?? 20_000),
      });
    } catch {
      throw new PortsError('erp_unreachable', 'The shop system is not answering right now.', 503);
    }
    let answer: Answer | null = null;
    try {
      const json = (await res.json()) as { message?: Answer } & Partial<Answer>;
      answer = (json.message ?? json) as Answer; // ERPNext wraps return values in {"message": ...}
    } catch {
      answer = null;
    }
    if (!answer || typeof answer.ok !== 'boolean') throw new PortsError('erp_unreachable', 'The shop system gave an unreadable answer.', 502);
    if (!answer.ok) {
      const reason = answer.reason;
      if (reason === 'out_of_stock') throw new PortsError('out_of_stock', 'Something in your basket has just sold out.', 409);
      if (reason === 'not_found') throw new PortsError('not_purchasable', 'A product in the basket is no longer sold.', 409);
      if (res.status >= 500) throw new PortsError('erp_unreachable', 'The shop system could not finish this right now.', 503);
      throw new PortsError('erp_refused', `The shop system refused: ${reason}`, 502);
    }
    return answer.body as T;
  }

  type Wire = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

  return {
    name: 'connector',
    async catalogue(): Promise<Catalogue> {
      const c = await call<Wire>('catalogue', { channel: o.channel });
      const products: CatalogueItem[] = (c.products as Wire[]).map((p) => ({
        uid: p.uid, handle: p.handle, title: p.title, summary: p.summary ?? '', priceMinor: p.price_minor, compareAtMinor: p.compare_at_minor ?? null,
        currency: p.currency, availability: p.availability, purchasable: !!p.purchasable, images: p.images ?? [], collections: p.collections ?? [], sellableQty: p.sellable_qty,
      }));
      const collections = (c.collections as Wire[]).map((x) => ({ handle: x.handle, title: x.title, description: x.description ?? '', productUids: x.product_uids ?? [] }));
      return { products, collections };
    },
    async deliveryOptions() {
      const d = await call<Wire>('delivery_options');
      return (d.options as Wire[]).map((x) => ({ id: x.id, kind: x.kind, label: x.label, feeMinor: x.fee_minor, etaDays: x.eta_days ?? null, areas: x.areas ?? [] }));
    },
    async quoteCart(req) {
      // Deals: the ERP prices the basket with its own Pricing Rules and returns discount_minor; the basket view shows
      // core/deals.ts's working (same rule) as a preview only. The connector checks the total again at place order.
      const q = await call<Wire>('quote_cart', { cart_id: req.cartId, lines: req.lines, fulfilment_id: req.fulfilment.id, currency: req.currency });
      return {
        lines: (q.lines as Wire[]).map((l) => ({ uid: l.uid, qty: l.qty, lineMinor: l.line_minor })),
        subtotalMinor: q.subtotal_minor, deliveryMinor: q.delivery_minor, discountMinor: q.discount_minor, taxMinor: q.tax_minor, totalMinor: q.total_minor, currency: q.currency,
      };
    },
    async initiatePayment(req) {
      const p = await call<Wire>('payment_initiate', {
        reference: req.reference, amount_minor: req.amountMinor, currency: req.currency,
        customer: { first_name: req.customer.firstName, last_name: req.customer.lastName, email: req.customer.email, phone: req.customer.phone },
        billing: req.billing, return_url: req.returnUrl, description: req.description,
      });
      if (p.kind === 'redirect') {
        if (!trusted(p.url)) throw new PortsError('erp_refused', 'The payment page address is not on the allowed list.', 502);
        return { kind: 'redirect', url: p.url };
      }
      if (!trusted(p.sdk_url) || !/^[A-Za-z_$][\w$]{0,40}$/.test(p.fn ?? 'payablePayment')) {
        throw new PortsError('erp_refused', 'The payment script address is not on the allowed list.', 502);
      }
      return { kind: 'sdk', sdkUrl: p.sdk_url, fn: p.fn ?? 'payablePayment', payload: p.payload };
    },
    async paymentStatus(reference) {
      const s = await call<Wire>('payment_status', { reference });
      return { status: s.status, verified: !!s.verified, amountMinor: s.amount_minor ?? null, currency: s.currency ?? null, transactionId: s.transaction_id ?? null };
    },
    async placeOrder(req) {
      const r = await call<Wire>('place_order', {
        order_id: req.orderId, number: req.number, lines: req.lines,
        quote: { quote_id: req.quote.quoteId, total_minor: req.quote.totalMinor, currency: req.quote.currency },
        payment: { reference: req.payment.reference, transaction_id: req.payment.transactionId, amount_minor: req.payment.amountMinor, paid_on: req.payment.paidOn },
        shopper: { email: req.shopper.email, phone: req.shopper.phone, first_name: req.shopper.firstName, last_name: req.shopper.lastName },
        fulfilment: { option_id: req.fulfilment.optionId, kind: req.fulfilment.kind },
        ship_to: req.shipTo, bill_to: req.billTo ?? null, note: req.note,
      });
      return { erpRef: r.erp_ref, replay: !!r.replay };
    },
    // TODO(connector): surge_site_connector must add `customer_upsert` (scope `orders`). It maps to the ERP Customer
    // (external key: customer_id, the site's customer id) and its Address records (key: address id; addresses missing
    // from the list were deleted on the site, so unlink or disable them). Ignore an upsert whose revision is older than
    // the last one applied. Answer {erp_ref: <Customer name>}. Align the address fields with the address book on the
    // connector repo's `dose-submodule` branch. Never expect password data here: the site never sends it.
    // DN-15: it also carries email_verified, and each address's is_default_shipping / is_default_billing (is_default is the
    // shipping one); place_order carries bill_to (the billing address, signed-in customers) next to ship_to.
    async upsertCustomer(input) {
      const r = await call<Wire>('customer_upsert', {
        customer_id: input.customerId, revision: input.revision, name: input.name, email: input.email, phone: input.phone,
        email_verified: input.emailVerified,
        addresses: input.addresses.map((a) => ({
          id: a.id, label: a.label ?? null, name: a.name, line1: a.line1, line2: a.line2, city: a.city, district: a.district, phone: a.phone,
          is_default: a.isDefault, is_default_shipping: a.defaultShipping, is_default_billing: a.defaultBilling,
        })),
      });
      return { erpRef: String(r.erp_ref) };
    },
  };
}
