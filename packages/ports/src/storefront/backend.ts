import { PortsError, type Availability, type Collection, type DeliveryOption, type OrderProgress, type OrderProgressState, type ProductOption } from '../contract.ts';
import type { Catalogue, CatalogueItem, CatalogueVariant, ErpBackend } from '../core/backend.ts';
import { EnvelopeError, MemoryNonceStore, signRequest, verify, type KeyService, type ResponsePayload, type SigningKey, type VerifyingKey } from './envelope.ts';
import { MemoryFeedStore, opsFor, type FeedSnapshot, type FeedStore, type Op } from './feed-store.ts';
import { packBody, unpackBody } from './packing.ts';

/*
 * The ERP backend for the ERP team's storefront_connector (connector-repo; decision of 3 Nov 2026, reversing DN-1's own
 * connector). Runs only on the website's server.
 *
 * Live signed calls, as the 9c5f730 decision keeps them: quote_cart, payment_initiate, payment_status, place_order and
 * customer_apply. Every request is signed with `<merchant>.platform-<scope>` (the method's scope in the connector's
 * guard.py METHOD_REGISTRY) and every reply must be signed by the site's own `connector` key, for this site, and carry
 * our request's nonce. An unsigned or unbound answer is never read as a result.
 *
 * The catalogue and the delivery choices come from the connector's change feed (feed_changes) plus stock_sweep,
 * price_projection and variant_sweep (figures that move without a document save), kept in a FeedStore (feed-store.ts).
 * A shop runs the feed sync job (sync.ts) inside its server with the store in its Postgres, so pages read the shop's
 * own copy; without the job the adapter pulls on read, into memory.
 */

export interface StorefrontOptions {
  /** The merchant's ERPNext site, e.g. https://acme.erp.example (http only for 127.0.0.1 or localhost). */
  baseUrl: string;
  /** The ERPNext site name the envelopes are bound to, e.g. dose.localhost. */
  site: string;
  merchant: string;
  /** The Storefront Channel, e.g. dose-web. */
  channel: string;
  /** The connector's integration user (Frappe token auth). */
  apiKey: string;
  apiSecret: string;
  /** JSON: {kid: {merchant, scope, privateJwk?, publicJwk}} - the platform-* private keys and the site's connector public key. */
  keys: string;
  /** Origins the ERP may point the shopper's browser at (the payment SDK). */
  allowedPaymentOrigins: string[];
  timeoutMs?: number;
  fetch?: typeof fetch;
  now?: () => number;
  /** Where the feed is kept (feed-store.ts). Default: in memory, pulled on read. */
  feedStore?: FeedStore;
  /** Pull the feed on every read. Default: true without a feedStore; false with one (the feed sync job pulls). */
  syncOnRead?: boolean;
}

type Scope = 'read' | 'quote' | 'orders' | 'writeback';

/** Each method this adapter calls: its credential scope and, for `body_as='arg'`, the one parameter the body is. */
const METHODS: Record<string, { scope: Scope; arg?: string }> = {
  feed_changes: { scope: 'read' },
  stock_sweep: { scope: 'read' },
  price_projection: { scope: 'read' },
  variant_sweep: { scope: 'read' },
  order_lifecycle: { scope: 'read' },
  payment_status: { scope: 'read' },
  quote_cart: { scope: 'quote', arg: 'cart' },
  payment_initiate: { scope: 'quote' },
  place_order: { scope: 'orders', arg: 'payload' },
  customer_apply: { scope: 'writeback' },
};

const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;

type Wire = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

interface KeyEntry {
  merchant: string;
  scope: string;
  privateJwk?: Record<string, unknown>;
  publicJwk: Record<string, unknown>;
  retired_at?: number;
}

/** The key blob as a KeyService. Refuses a blob with another merchant's keys or without the site's connector key. */
export function storefrontKeyService(json: string, merchant: string): KeyService {
  let blob: Record<string, KeyEntry>;
  try {
    blob = JSON.parse(json);
  } catch {
    throw new Error('ERP_STOREFRONT_KEYS is not valid JSON');
  }
  const entries = Object.entries(blob ?? {});
  for (const [kid, e] of entries) {
    if (e.merchant !== merchant) throw new Error(`ERP_STOREFRONT_KEYS: key ${kid} is for merchant ${e.merchant}, not ${merchant}`);
    if (e.scope === 'connector' && e.privateJwk) throw new Error(`ERP_STOREFRONT_KEYS: ${kid} holds the connector's PRIVATE key; the site must only hold its public half`);
  }
  if (!entries.some(([, e]) => e.scope === 'connector')) throw new Error("ERP_STOREFRONT_KEYS has no connector key: the ERP's replies could not be checked");
  return {
    async signingKey(m: string, scope: string): Promise<SigningKey> {
      const found = entries.find(([, e]) => e.merchant === m && e.scope === scope && e.privateJwk && e.retired_at === undefined);
      if (!found) throw new EnvelopeError('unknown_kid', `no ${m}.${scope} signing key`);
      return { kid: found[0], merchant: m, scope: scope as SigningKey['scope'], privateJwk: found[1].privateJwk as SigningKey['privateJwk'] };
    },
    async verifyingKeys(kid: string): Promise<VerifyingKey[]> {
      const e = blob[kid];
      if (!e || e.scope !== 'connector') return []; // only the site's own key may authenticate a reply
      return [{ kid, merchant: e.merchant, scope: 'connector', publicJwk: e.publicJwk as VerifyingKey['publicJwk'], ...(e.retired_at ? { retiredAt: e.retired_at } : {}) }];
    },
  };
}

/** A storefront variant uid: the template listing's uid and the ERPNext item code of the size. */
export const variantUid = (listingUid: string, itemCode: string) => `${listingUid}~${itemCode}`;
const splitUid = (uid: string): { listing: string; variant: string | null } => {
  const i = uid.indexOf('~');
  return i < 0 ? { listing: uid, variant: null } : { listing: uid.slice(0, i), variant: uid.slice(i + 1) };
};

const STATES: OrderProgressState[] = ['placed', 'shipped', 'delivered', 'cancelled', 'returned', 'refunded'];

/** The connector's lifecycle answer for one order (lifecycle.py) as the shop shows it: state, dates, tracking, payment. */
export function progressOf(o: Wire, asOf?: string): OrderProgress {
  const state = STATES.includes(o.state) ? (o.state as OrderProgressState) : 'placed';
  const out: OrderProgress = {
    state,
    shippedAt: o.shipped_at ?? null,
    deliveredAt: o.delivered_at ?? null,
    cancelledAt: o.cancelled_at ?? null,
    returnedAt: o.returned_at ?? null,
    refundedAt: o.refunded_at ?? null,
    tracking: ((o.tracking ?? []) as Wire[]).map((t) => ({ courier: t.courier_name ?? null, number: t.tracking_number ?? null })),
    asOf: asOf ?? new Date().toISOString(),
  };
  const pay = o.payment as Wire | undefined;
  if (pay && ['unpaid', 'part_paid', 'paid'].includes(pay.state)) {
    out.payment = { state: pay.state, paidMinor: Number(pay.paid_minor ?? 0), dueMinor: Number(pay.due_minor ?? 0), paidAt: pay.paid_at ?? null };
  }
  return out;
}

/**
 * The struck-through "was" price (DC, 3 Nov 2026: show discounts slashed): the higher of the merchant's compare-at price
 * and the price-list price before a pricing-rule discount, and only when it is above what the shopper pays today. A
 * stale or future compare-at price that is not above today's price never shows.
 */
export function wasPrice(todayMinor: number, ...candidates: unknown[]): number | null {
  const nums = candidates.map(Number).filter((n) => Number.isFinite(n) && n > 0);
  const best = nums.length ? Math.max(...nums) : 0;
  return best > todayMinor ? best : null;
}

const band = (b: unknown, preorder: boolean): Availability => {
  if (preorder) return 'preorder';
  if (b === 'in_stock') return 'in_stock';
  if (b === 'low') return 'low';
  return 'out';
};

/** The words of a Frappe exception reply (`_server_messages` or `exception`), for a refusal message. */
function frappeMessage(parsed: unknown): string {
  const p = (parsed ?? {}) as { _server_messages?: string; exception?: string; exc_type?: string };
  try {
    const list = JSON.parse(p._server_messages ?? '[]') as string[];
    const first = list.map((m) => { try { return (JSON.parse(m) as { message?: string }).message ?? m; } catch { return m; } })[0];
    if (first) return String(first).replace(/<[^>]+>/g, '');
  } catch {
    /* fall through */
  }
  return String(p.exception ?? p.exc_type ?? '').replace(/^[\w.]+Error:\s*/, '');
}

export type StorefrontBackend = ErpBackend & {
  /** One pull of the feed and the sweeps into the feed store (the feed sync job's work). */
  pull(signal?: AbortSignal): Promise<{ changes: number }>;
  feedStore: FeedStore;
};

export function createStorefrontBackend(o: StorefrontOptions): StorefrontBackend {
  const base = new URL(o.baseUrl);
  if (base.protocol !== 'https:' && !LOCAL.test(base.origin)) throw new Error('ERP_BASE_URL must use https (only a local test address may use http)');
  const keys = storefrontKeyService(o.keys, o.merchant);
  const allowed = new Set(o.allowedPaymentOrigins.map((x) => new URL(x).origin));
  const trusted = (url: string) => {
    try {
      return allowed.has(new URL(url).origin);
    } catch {
      return false;
    }
  };
  const doFetch = o.fetch ?? fetch;
  const now = o.now ?? Date.now;
  const root = o.baseUrl.replace(/\/+$/, '');

  async function call<T = Wire>(method: string, params: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
    const spec = METHODS[method];
    const key = await keys.signingKey(o.merchant, `platform-${spec.scope}`);
    const body = spec.arg ? params[spec.arg] : params;
    const opts = { site: o.site, merchant: o.merchant, method: `storefront_connector.api.${method}`, body: body ?? null, now: now() };
    let signed;
    try {
      signed = await signRequest(opts, key);
    } catch (err) {
      if (!(err instanceof EnvelopeError && err.reason === 'over_cap')) throw err;
      signed = await signRequest({ ...opts, body: packBody(body) }, key); // a big basket travels packed (packing.ts)
    }
    let res: Response;
    try {
      res = await doFetch(`${root}/api/method/storefront_connector.api.${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `token ${o.apiKey}:${o.apiSecret}` },
        body: JSON.stringify({ envelope: signed.envelope }),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(o.timeoutMs ?? 20_000)]) : AbortSignal.timeout(o.timeoutMs ?? 20_000),
      });
    } catch (err) {
      if (signal?.aborted) throw signal.reason ?? err;
      throw new PortsError('erp_unreachable', 'The shop system is not answering right now.', 503);
    }
    let parsed: unknown = null;
    try {
      parsed = await res.json();
    } catch {
      parsed = null;
    }
    const message = (parsed as { message?: Wire } | null)?.message;
    if (!message || message.signed !== true || typeof message.envelope !== 'string') {
      // Frappe's own exception (a frappe.throw inside the method), or the guard's unsigned refusal. Never a result.
      const words = frappeMessage(parsed) || (typeof message?.error === 'string' ? message.error : '');
      if (/pickup_branch_out_of_stock/.test(words)) throw new PortsError('out_of_stock', 'The pickup branch no longer has everything in your basket.', 409);
      if (res.status >= 500 || res.status === 0) throw new PortsError('erp_unreachable', 'The shop system could not finish this right now.', 503);
      if (res.ok) throw new PortsError('erp_refused', 'The shop system gave an answer that is not signed.', 502);
      throw new PortsError('erp_refused', `The shop system refused: ${words || res.status}`, 502);
    }
    let payload: ResponsePayload;
    try {
      const out = await verify(message.envelope, {
        expectedAudience: 'surge-platform',
        expectedSite: o.site,
        expectedMerchant: o.merchant,
        keys,
        nonces: new MemoryNonceStore(),
        now: now(),
      });
      payload = out.payload as ResponsePayload;
    } catch (err) {
      throw new PortsError('erp_refused', `The shop system's answer could not be checked (${err instanceof EnvelopeError ? err.reason : 'unreadable'}).`, 502);
    }
    const replyBody = unpackBody(payload.body) as Wire;
    if (payload.ok === false) {
      throw new PortsError('erp_refused', `The shop system refused: ${typeof replyBody?.error === 'string' ? replyBody.error : 'refused'}`, 502);
    }
    if (payload.iss !== 'connector' || payload.nonce !== signed.payload.nonce) {
      throw new PortsError('erp_refused', 'The shop system answered a different request.', 502);
    }
    return replyBody as T;
  }

  // ------------------------------------------------------------------ the feed, kept in the FeedStore

  const store: FeedStore = o.feedStore ?? new MemoryFeedStore();
  // Without a feed sync job (sync.ts) the adapter pulls on read, as often as the core's 30-second cache asks.
  const syncOnRead = o.syncOnRead ?? !o.feedStore;

  /** One pull: feed pages from the saved cursor (each page saved with its cursor), then the sweeps. */
  async function pull(signal?: AbortSignal): Promise<{ changes: number }> {
    let seq = await store.cursor();
    let changes = 0;
    for (let guard = 0; guard < 1000; guard++) {
      signal?.throwIfAborted();
      const r = await call('feed_changes', { since_seq: seq, limit: 500 }, signal);
      const rows = (r.changes ?? []) as Wire[];
      const next = Number(r.next_seq ?? seq);
      // Order progress for the documents this page marked, saved WITH the page: a crash can never skip an update.
      const progress = await lifecycleOps(rows, signal);
      await store.applyPage([...rows.flatMap((c) => opsFor(c, o.channel)), ...progress], next);
      changes += rows.length;
      seq = next;
      if (!r.has_more) break;
    }
    const [stock, prices, variants] = await Promise.all([
      paged('stock_sweep', { channel: o.channel }, ['levels'], signal),
      paged('price_projection', { channel: o.channel }, ['prices', 'variant_prices'], signal),
      paged('variant_sweep', { channel: o.channel }, ['variants'], signal),
    ]);
    signal?.throwIfAborted();
    await store.saveSweeps({ stock: stock.levels, prices: prices.prices, variantPrices: prices.variant_prices, variants: variants.variants, options: variants.options ?? {}, at: new Date(now()).toISOString() });
    return { changes };
  }

  /**
   * The ERP's progress for the orders behind a feed page's `document` and `order` markers (Sales Order, Delivery Note,
   * invoices, payments, the order ledger): order_lifecycle resolves each document to its order, at most 50 a call.
   */
  async function lifecycleOps(rows: Wire[], signal?: AbortSignal): Promise<Op[]> {
    const seen = new Set<string>();
    const documents: { doctype: string; name: string }[] = [];
    for (const c of rows) {
      if ((c.kind !== 'document' && c.kind !== 'order') || !c.ref_doctype || !c.ref_name) continue;
      const key = `${c.ref_doctype}\u0000${c.ref_name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      documents.push({ doctype: String(c.ref_doctype), name: String(c.ref_name) });
    }
    const ops: Op[] = [];
    for (let i = 0; i < documents.length; i += 50) {
      signal?.throwIfAborted();
      const r = await call('order_lifecycle', { documents: documents.slice(i, i + 50) }, signal);
      for (const ord of (r.orders ?? []) as Wire[]) {
        if (ord.found && ord.storefront_uid) ops.push({ kind: 'order', key: String(ord.storefront_uid), value: progressOf(ord, r.as_of) });
      }
    }
    return ops;
  }

  /** What pages read: the store. Without a sync job, pull first; with one, only before the very first sync. */
  async function view(): Promise<FeedSnapshot> {
    let snap = await store.snapshot();
    if (syncOnRead || !snap.sweeps) {
      await store.tryLock(() => pull(AbortSignal.timeout(o.timeoutMs ?? 20_000)));
      snap = await store.snapshot();
    }
    return snap;
  }

  async function paged(method: string, extra: Record<string, unknown>, listKeys: string[], signal?: AbortSignal): Promise<Record<string, Wire[]> & { options?: Wire }> {
    const out: Record<string, Wire[]> & { options?: Wire } = Object.fromEntries(listKeys.map((k) => [k, [] as Wire[]]));
    let after: string | null = null;
    for (let guard = 0; guard < 1000; guard++) {
      signal?.throwIfAborted();
      const r: Wire = await call(method, { ...extra, ...(after ? { after } : {}), limit: 200 }, signal);
      for (const k of listKeys) out[k].push(...((r[k] ?? []) as Wire[]));
      if (r.options) out.options = { ...(out.options ?? {}), ...r.options };
      const page = r.page as Wire | undefined;
      if (!page?.has_more || !page.next_after) return out;
      after = String(page.next_after);
    }
    return out;
  }

  return {
    name: 'connector',
    pull,
    feedStore: store,

    async orderProgress(orderIds: string[]) {
      // From the shop's copy only: progress arrives with the feed sync, never a call per page.
      const kept = (await store.snapshot()).items.order;
      const out: Record<string, OrderProgress> = {};
      for (const id of orderIds) {
        const p = kept.get(id);
        if (p) out[id] = p as OrderProgress;
      }
      return out;
    },

    async catalogue(): Promise<Catalogue> {
      const snap = await view();
      const sw = snap.sweeps;
      if (!sw) throw new PortsError('erp_unreachable', 'The shop has not synced its catalogue from the shop system yet.', 503);
      const level = new Map(sw.stock.map((l) => [l.storefront_uid, l]));
      const price = new Map(sw.prices.map((p) => [p.storefront_uid, p]));
      const vprice = new Map(sw.variantPrices.map((p) => [p.item_code, p]));
      const byTemplate = new Map<string, Wire[]>();
      for (const v of sw.variants) byTemplate.set(v.storefront_uid, [...(byTemplate.get(v.storefront_uid) ?? []), v]);

      const memberOf = new Map<string, string[]>();
      for (const col of snap.items.collection.values()) {
        for (const m of (col.members ?? []) as Wire[]) memberOf.set(m.storefront_uid, [...(memberOf.get(m.storefront_uid) ?? []), col.handle]);
      }

      const products: CatalogueItem[] = [];
      for (const [uid, l] of snap.items.listing) {
        if (l.listing_state !== 'live' || l.channel !== o.channel || l.is_pack) continue;
        const pr = price.get(uid);
        const lv = level.get(uid);
        const preorder = !!l.is_preorder;
        const priceMinor = Number(pr?.display_price_minor ?? l.price_minor ?? 0);
        const item: CatalogueItem = {
          uid,
          handle: l.handle,
          title: l.title ?? l.handle,
          summary: l.erp_description ?? '',
          priceMinor,
          compareAtMinor: pr ? wasPrice(priceMinor, pr.compare_at_price_minor, pr.price_list_rate_minor) : wasPrice(priceMinor, l.compare_at_minor),
          currency: l.currency,
          availability: band(lv?.band, preorder),
          purchasable: !!(pr?.purchasable ?? l.purchasable),
          images: [], // pictures come from the CMS, never the ERP
          collections: Array.isArray(l.collections) ? (l.collections as Wire[]).map((c) => c.handle ?? c).filter(Boolean) : (memberOf.get(uid) ?? []),
          productType: l.item_group ?? null,
          sellableQty: Number(lv?.sellable_qty ?? 0),
        };
        const vs = byTemplate.get(uid);
        if (l.has_variants && vs?.length) {
          const opts = ((sw.options?.[uid] ?? []) as Wire[]).map((x) => ({ name: String(x.name), values: (x.values as string[]).map((value) => ({ value })) })) as ProductOption[];
          const names = opts.map((x) => x.name);
          item.options = opts;
          item.variants = vs.map((v): CatalogueVariant => {
            const vp = vprice.get(v.item_code);
            return {
              uid: variantUid(uid, v.item_code),
              sku: v.item_code,
              options: Object.fromEntries(((v.values ?? []) as string[]).map((val, i) => [names[i] ?? `Option ${i + 1}`, val])),
              priceMinor: Number(vp?.display_price_minor ?? priceMinor),
              compareAtMinor: vp ? wasPrice(Number(vp.display_price_minor ?? priceMinor), vp.compare_at_price_minor, vp.price_list_rate_minor) : null,
              availability: band(v.band, preorder),
              purchasable: item.purchasable && !v.fail_closed,
              sellableQty: Number(v.sellable_qty ?? 0),
            };
          });
          // "From" the cheapest size, with that size's "was" price.
          const cheapest = item.variants.reduce((a, b) => (b.priceMinor < a.priceMinor ? b : a));
          item.priceMinor = cheapest.priceMinor;
          item.compareAtMinor = cheapest.compareAtMinor;
          // The feed carries stock per variant, not for the listing as a whole: the product's band and quantity come
          // from its variants (otherwise a product with sizes reads as sold out and none of its sizes can be bought).
          const bands = item.variants.map((v) => v.availability);
          item.availability = bands.includes('in_stock') ? 'in_stock' : bands.includes('low') ? 'low' : bands.includes('preorder') ? 'preorder' : 'out';
          item.sellableQty = item.variants.reduce((n, v) => n + v.sellableQty, 0);
        }
        products.push(item);
      }
      const shown = new Set(products.map((p) => p.uid));
      const collections: Collection[] = [...snap.items.collection.values()]
        .filter((c) => !c.channel || c.channel === o.channel)
        .sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0))
        .map((c) => ({
          handle: c.handle,
          title: c.title ?? c.handle,
          description: c.description ?? '',
          productUids: ((c.members ?? []) as Wire[]).slice().sort((a, b) => a.position - b.position).map((m) => m.storefront_uid).filter((u: string) => shown.has(u)),
        }));
      return { products, collections };
    },

    async deliveryOptions(): Promise<DeliveryOption[]> {
      const snap = await view();
      const out: DeliveryOption[] = [];
      for (const z of snap.items.zone.values()) {
        if (!z.active || z.fee_error) continue;
        out.push({ id: `zone:${z.zone}`, kind: 'delivery', label: z.zone_name ?? z.zone, feeMinor: Number(z.fee_minor ?? 0), etaDays: z.lead_time_days ?? null, areas: (z.districts ?? []) as string[] });
      }
      if (snap.items.settings.get(o.channel)?.pickup_offered) {
        for (const p of snap.items.pickup.values()) {
          if (!p.active) continue;
          out.push({ id: `pickup:${p.location}`, kind: 'pickup', label: p.location_name ?? p.location, feeMinor: 0, etaDays: null, areas: [] });
        }
      }
      return out;
    },

    async quoteCart(req) {
      const q = await call('quote_cart', { cart: cartOf(req.cartId, req.lines, req.currency, await fulfilmentOf(req.fulfilment, null)) });
      return pricedOf(q, req.lines);
    },

    async initiatePayment(req) {
      const p = await call('payment_initiate', {
        reference: req.reference, amount_minor: req.amountMinor, currency: req.currency,
        customer: { first_name: req.customer.firstName, last_name: req.customer.lastName, email: req.customer.email, mobile: req.customer.phone },
        billing: req.billing, return_url: req.returnUrl, description: req.description,
      });
      if (!trusted(p.sdk_url)) throw new PortsError('erp_refused', 'The payment script address is not on the allowed list.', 502);
      return { kind: 'sdk', sdkUrl: p.sdk_url, fn: 'payablePayment', payload: p.payload };
    },

    async paymentStatus(reference) {
      const s = await call('payment_status', { reference });
      const status = (['paid', 'pending', 'declined'] as const).find((x) => x === s.status) ?? 'none';
      return { status, verified: !!s.verified, amountMinor: s.amount_minor ?? null, currency: s.currency ?? null, transactionId: s.transaction_id ?? null };
    },

    async placeOrder(req) {
      // An address in the connector's words (delivery.py ship_to, billing.py bill_to): `postal_code`, the district, and
      // the shopper's name and phone, which our addresses do not repeat.
      const who = { name: [req.shopper.firstName, req.shopper.lastName].filter(Boolean).join(' '), phone: req.shopper.phone };
      const wire = (a: { name?: string; line1: string; line2: string; city: string; postcode: string; area: string }) =>
        ({ name: a.name || who.name, phone: who.phone, line1: a.line1, line2: a.line2, city: a.city, postal_code: a.postcode, ...(a.area ? { district: a.area } : {}) });
      const r = await call('place_order', {
        payload: {
          storefront_uid: req.orderId,
          order_number: req.number,
          cart: cartOf(req.cartId, req.lines, req.quote.currency, await fulfilmentOf({ id: req.fulfilment.optionId, kind: req.fulfilment.kind }, req.shipTo && wire(req.shipTo))),
          quote: { grand_total_minor: req.quote.totalMinor, currency: req.quote.currency },
          payment: { amount_minor: req.payment.amountMinor, currency: req.quote.currency, gateway: 'payable', gateway_ref: req.payment.reference, transaction_id: req.payment.transactionId, paid_on: req.payment.paidOn },
          shopper: { email: req.shopper.email, phone: req.shopper.phone, first_name: req.shopper.firstName, last_name: req.shopper.lastName },
          ...(req.note ? { order_note: req.note } : {}),
          // The billing address (connector change B): saved on the shopper's Customer and as the order's customer_address.
          ...(req.billTo ? { bill_to: wire(req.billTo) } : {}),
        },
      });
      // A repeat of an order already placed answers idempotent_replay (ordering._replay).
      return { erpRef: String(r.sales_order ?? r.storefront_uid ?? req.orderId), replay: r.idempotent_replay === true };
    },

    async upsertCustomer(input) {
      const [first, ...rest] = input.name.trim().split(/\s+/);
      const r = await call('customer_apply', {
        shoppers: [{
          kind: 'update',
          message_id: `${input.customerId}:${input.revision}`,
          channel: o.channel,
          shopper: { ref: input.customerId, email: input.email, phone: input.phone, first_name: first ?? '', last_name: rest.join(' '), account: true },
          // Newer revisions only (an older one answers 'stale'); latest edit wins against staff edits in the ERP.
          revision: input.revision,
          ...(input.editedAt ? { edited_at: input.editedAt } : {}),
          // The whole address book: ids missing here are disabled in the ERP; [] empties it.
          addresses: input.addresses.map((a) => ({
            id: a.id, name: a.name, line1: a.line1, line2: a.line2, city: a.city, district: a.district, postcode: '', phone: a.phone,
            default_billing: a.defaultBilling, default_shipping: a.defaultShipping,
          })),
        }],
      });
      const result = ((r.results ?? []) as Wire[])[0] ?? {};
      if (result.result === 'refused') throw new PortsError('erp_refused', `The shop system refused the customer: ${result.why ?? 'refused'}`, 502);
      return { erpRef: String(result.customer_ref ?? input.customerId) };
    },
  };

  /** The connector's cart: a size names its template listing and, in `variant`, the size's item code. */
  function cartOf(cartId: string, lines: { uid: string; qty: number }[], currency: string, fulfilment: Wire | null): Wire {
    return {
      cart_id: cartId,
      channel: o.channel,
      currency,
      lines: lines.map((l, i) => {
        const { listing, variant } = splitUid(l.uid);
        return { line_id: `l${i + 1}`, storefront_uid: listing, qty: l.qty, pack_instance_id: null, pack_uid: null, ...(variant ? { variant } : {}) };
      }),
      ...(fulfilment ? { fulfilment } : {}),
    };
  }

  /** Our delivery choice as the connector's fulfilment. A zone's fee and lead time are the zone's, so any of its districts quotes the same. */
  async function fulfilmentOf(opt: { id: string; kind: string; areas?: string[] }, shipTo: { district?: string } | null): Promise<Wire | null> {
    if (opt.id.startsWith('pickup:')) return { method: 'pickup', location: opt.id.slice('pickup:'.length) };
    if (opt.id.startsWith('zone:')) {
      const zone = (await store.snapshot()).items.zone.get(opt.id.slice('zone:'.length));
      const districts = (zone?.districts ?? opt.areas ?? []) as string[];
      const district = shipTo?.district && districts.includes(shipTo.district) ? shipTo.district : districts[0];
      if (!district) throw new PortsError('invalid_input', 'This delivery choice covers no district.', 400);
      // The ship-to's district is the one delivered to: the connector refuses a ship-to that disagrees with it.
      return { method: 'delivery', district, ...(shipTo ? { ship_to: { ...shipTo, district } } : {}) };
    }
    return null;
  }

  function pricedOf(q: Wire, lines: { uid: string; qty: number }[]) {
    const delivery = Number(q.fulfilment?.fee_minor ?? 0);
    const discount = Number(q.discount?.applied_minor ?? 0);
    const total = Number(q.grand_total_minor);
    const got = (q.lines ?? []) as Wire[];
    return {
      lines: lines.map((l, i) => ({ uid: l.uid, qty: l.qty, lineMinor: Number(got[i]?.amount_minor ?? 0) })),
      subtotalMinor: total - delivery + discount,
      deliveryMinor: delivery,
      discountMinor: discount,
      taxMinor: Number(q.tax_total_minor ?? 0),
      totalMinor: total,
      currency: q.currency,
    };
  }
}
