import { PortsError, type Collection, type Deal, type DeliveryOption, type OrderProgress } from '../contract.ts';
import { sellables, type CatalogueItem, type CustomerUpsert, type ErpBackend, type PlaceOrderRequest } from '../core/backend.ts';
import { activeDeals, applyDeals, dealLines } from '../core/deals.ts';
import { MOCK_COLLECTIONS, MOCK_DELIVERY, MOCK_PRODUCTS } from './catalog.ts';
import { MockGateway } from './gateway.ts';

export interface MockBackendOptions {
  gatewaySecret: string;
  /** A site's own sample catalogue (products, collections, delivery) instead of the built-in test shop. */
  catalogue?: { products: CatalogueItem[]; collections: Collection[]; delivery?: DeliveryOption[]; deals?: Deal[] };
  /** Make the "ERP" fail, to test how the site copes (like Dose's fault-proxy). */
  faults?: { catalogue?: boolean; quote?: boolean; place?: boolean; refusePlace?: boolean; customer?: boolean };
}

/** An in-memory stand-in for the ERP connector. It also records the orders it "placed". */
export function createMockBackend(opts: MockBackendOptions) {
  const gateway = new MockGateway(opts.gatewaySecret);
  const placed = new Map<string, PlaceOrderRequest & { erpRef: string }>();
  let erpSeq = 0;
  /** Every customer upsert the mock received, oldest first (what the ERP connector would get). */
  const customerUpserts: (CustomerUpsert & { erpRef: string })[] = [];
  const customerRefs = new Map<string, string>();
  /** Order progress the mock ERP reports, by orderId (tests and demos set it). */
  const progress = new Map<string, OrderProgress>();
  const products = opts.catalogue?.products ?? MOCK_PRODUCTS;
  const collections = opts.catalogue?.collections ?? MOCK_COLLECTIONS;
  const delivery = opts.catalogue?.delivery ?? MOCK_DELIVERY;
  const faults = { ...opts.faults };
  const fail = (what: string) => {
    throw new Error(`mock ERP fault: ${what}`);
  };

  const backend: ErpBackend = {
    name: 'mock',
    async catalogue() {
      if (faults.catalogue) fail('catalogue');
      return structuredClone({ products, collections, deals: opts.catalogue?.deals ?? [] });
    },
    async deliveryOptions() {
      return structuredClone(delivery);
    },
    async quoteCart(req) {
      if (faults.quote) fail('quote');
      const byUid = sellables(products);
      const lines = req.lines.map((l) => {
        const p = byUid.get(l.uid);
        if (!p) throw new Error(`unknown uid ${l.uid}`);
        return { uid: l.uid, qty: l.qty, lineMinor: p.priceMinor * l.qty };
      });
      const subtotalMinor = lines.reduce((n, l) => n + l.lineMinor, 0);
      const deliveryMinor = req.fulfilment.feeMinor;
      // Multi-buy deals with the same rule the basket view uses. The real ERP applies its own Pricing Rules instead.
      const today = req.today ?? new Date().toISOString().slice(0, 10);
      const { discountMinor } = applyDeals(dealLines(req.lines, byUid), activeDeals(opts.catalogue?.deals, today));
      return { lines, subtotalMinor, deliveryMinor, discountMinor, taxMinor: 0, totalMinor: subtotalMinor - discountMinor + deliveryMinor, currency: req.currency };
    },
    async initiatePayment(req) {
      return gateway.initiate(req);
    },
    async paymentStatus(reference) {
      return gateway.status(reference);
    },
    async placeOrder(req) {
      if (faults.place) fail('place');
      if (faults.refusePlace) throw new PortsError('erp_refused', 'mock ERP refuses this order', 502);
      const existing = placed.get(req.orderId);
      if (existing) return { erpRef: existing.erpRef, replay: true };
      const state = gateway.status(req.payment.reference);
      if (state.status !== 'paid' || state.amountMinor !== req.quote.totalMinor) throw new Error('mock ERP refuses: payment not confirmed for this amount');
      const erpRef = `SO-MOCK-${String(++erpSeq).padStart(5, '0')}`;
      placed.set(req.orderId, { ...req, erpRef });
      return { erpRef, replay: false };
    },
    async upsertCustomer(input) {
      if (faults.customer) fail('customer');
      let erpRef = customerRefs.get(input.customerId);
      if (!erpRef) {
        erpRef = `CUST-MOCK-${String(customerRefs.size + 1).padStart(5, '0')}`;
        customerRefs.set(input.customerId, erpRef);
      }
      customerUpserts.push({ ...structuredClone(input), erpRef });
      if (customerUpserts.length > 200) customerUpserts.shift();
      return { erpRef };
    },
    async orderProgress(orderIds) {
      // A placed order is `placed` until a test or the demo sets more (shipped, a tracking number) in `progress`.
      const out: Record<string, OrderProgress> = {};
      for (const id of orderIds) {
        const set = progress.get(id);
        if (set) out[id] = set;
        else if (placed.has(id)) out[id] = { state: 'placed', shippedAt: null, deliveredAt: null, cancelledAt: null, returnedAt: null, refundedAt: null, tracking: [], asOf: new Date().toISOString() };
      }
      return out;
    },
  };

  return { backend, gateway, placed, faults, customerUpserts, progress };
}
