import assert from 'node:assert/strict';
import { createPrivateKey, createSign, generateKeyPairSync } from 'node:crypto';
import { createStorefrontBackend, type StorefrontOptions } from '../src/storefront/backend.ts';
import { MemoryNonceStore, signResponse, verify, type KeyService } from '../src/storefront/envelope.ts';

/*
 * A fake storefront_connector for the adapter's tests: it checks our envelopes and signs its replies the way the real
 * one does (envelope.py). Shared by storefront.test.ts and storefront-sync.test.ts.
 */

export const MERCHANT = 'dose';
export const SITE = 'dose.localhost';
export const mint = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return { publicJwk: publicKey.export({ format: 'jwk' }), privateJwk: privateKey.export({ format: 'jwk' }) };
};
const SCOPES = ['platform-read', 'platform-quote', 'platform-orders', 'platform-writeback'];
const platform = Object.fromEntries(SCOPES.map((s) => [`dose.${s}.t1`, { scope: s, ...mint() }]));
const connector = mint();
const other = mint();

/** What the site holds: our public halves and its own key pair. */
const siteKeys: KeyService = {
  async signingKey(m, scope) {
    if (scope !== 'connector') throw new Error('site signs only as connector');
    return { kid: 'dose.connector.t1', merchant: m, scope: 'connector', privateJwk: connector.privateJwk as never };
  },
  async verifyingKeys(kid) {
    const e = platform[kid];
    return e ? [{ kid, merchant: MERCHANT, scope: e.scope as never, publicJwk: e.publicJwk as never }] : [];
  },
};

/** The site's adapter key blob: platform private keys, the connector's PUBLIC key. */
export const blob = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    ...Object.fromEntries(Object.entries(platform).map(([kid, e]) => [kid, { merchant: MERCHANT, scope: e.scope, privateJwk: e.privateJwk, publicJwk: e.publicJwk }])),
    'dose.connector.t1': { merchant: MERCHANT, scope: 'connector', publicJwk: connector.publicJwk },
    ...extra,
  });

/** A pushed event (typ surge/event) as the connector signs it, by default with the site's own connector key. */
export function signEvent(claims: Record<string, unknown>, privateJwk: unknown = connector.privateJwk): string {
  const h = Buffer.from(JSON.stringify({ alg: 'ES256', typ: 'surge/event', v: 1, kid: 'dose.connector.t1' })).toString('base64url');
  const p = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const sig = createSign('SHA256').update(`${h}.${p}`).sign({ key: createPrivateKey({ key: privateJwk as never, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `${h}.${p}.${sig.toString('base64url')}`;
}

const placed = new Set<string>();
export const LISTING = '01a0954d-b472-7def-98ca-d13e00e6cc4c';
export const SHIRT = '01a19da1-6eb6-7530-aaac-e7207f36c792';
export const FEED = [
  { seq: 1, kind: 'listing', storefront_uid: LISTING, payload: { storefront_uid: LISTING, handle: 'lime-can', title: 'Lime Can', listing_state: 'live', purchasable: true, is_pack: false, is_preorder: false, price_minor: 42000, compare_at_minor: null, currency: 'LKR', channel: 'dose-web', item_group: 'Cans' } },
  { seq: 2, kind: 'listing', storefront_uid: SHIRT, payload: { storefront_uid: SHIRT, handle: 'oxford', title: 'Oxford Shirt', listing_state: 'live', purchasable: true, is_pack: false, is_preorder: false, price_minor: 620000, currency: 'LKR', channel: 'dose-web', has_variants: true } },
  { seq: 3, kind: 'listing', storefront_uid: 'gone', payload: { storefront_uid: 'gone', handle: 'gone', listing_state: 'live', channel: 'dose-web' } },
  { seq: 4, kind: 'listing', storefront_uid: 'gone', payload: { storefront_uid: 'gone', deleted: true } },
  { seq: 5, kind: 'collection', payload: { handle: 'cans', title: 'Cans', channel: 'dose-web', sort_order: 1, members: [{ storefront_uid: LISTING, position: 0 }] } },
  { seq: 6, kind: 'delivery_settings', payload: { channel: 'dose-web', pickup_offered: true, zones: [{ zone: 'z1', zone_name: 'Colombo and Gampaha', channel: 'dose-web', districts: ['Colombo', 'Gampaha'], fee_minor: 35000, lead_time_days: 2, active: true }] } },
  { seq: 7, kind: 'pickup_location', payload: { location: 'p1', location_name: 'Counter', channel: 'dose-web', active: true } },
];

export interface FakeOptions {
  tamper?: 'unsigned' | 'nonce' | 'wrong_key';
  /** feed_changes answers this many rows a page (default: all). */
  pageSize?: number;
  /** The first feed_changes asked for rows after this seq fails once (a 502 with no body), as a dying ERP would. */
  failFeedOnceAfter?: number;
  /** Every call waits this long first. */
  delayMs?: number;
  /** A different feed (default FEED). */
  feed?: any[];
  /** order_lifecycle's answer per document name; a document not listed resolves to no order. */
  lifecycle?: Record<string, any>;
  /** order_lifecycle fails (a 502) every time. */
  failLifecycle?: boolean;
  /** price_projection answers these prices instead of the default ones. */
  prices?: { prices: any[]; variant_prices: any[] };
  /** stock_sweep sends no row for a listing with variants (only its variants carry stock), as the live ERP does. */
  noTemplateStock?: boolean;
  /** What health_readiness lists (default: connector 0.3.0's four, without `customer_addresses`). */
  capabilities?: string[];
  /** Every call answers this HTTP status with an unsigned body (a login wall, a rate limit, a proxy timeout). */
  failStatus?: number;
  /** This method answers a signed ok:false refusal. */
  refuse?: string;
  /** A method's answer body instead of the default one. */
  answers?: Record<string, any>;
  /** Only these methods wait `delayMs` (default: every method). */
  delayOnly?: string[];
}

export function fakeConnector(o: FakeOptions = {}) {
  let failed = false;
  const calls: { method: string; scope: string; kid: string; body: any }[] = [];
  const fetchFn = (async (url: string, init: any) => handle(url, init)) as unknown as typeof fetch;
  const handle = async (url: string, init: any) => {
    const method = String(url).split('storefront_connector.api.')[1];
    if (o.failStatus) return new Response(JSON.stringify({ exc_type: 'PermissionError' }), { status: o.failStatus });
    if (o.delayMs && (!o.delayOnly || o.delayOnly.includes(method))) await new Promise((r, j) => { const t = setTimeout(r, o.delayMs); init.signal?.addEventListener('abort', () => { clearTimeout(t); j(init.signal.reason); }); });
    const auth = init.headers.authorization;
    assert.equal(auth, 'token k:s');
    const { envelope } = JSON.parse(init.body);
    const v = await verify(envelope, { expectedAudience: 'connector', expectedSite: SITE, expectedMerchant: MERCHANT, expectedMethod: `storefront_connector.api.${method}`, keys: siteKeys, nonces: new MemoryNonceStore() });
    const header = JSON.parse(Buffer.from(envelope.split('.')[0], 'base64url').toString());
    calls.push({ method, scope: platform[header.kid].scope, kid: header.kid, body: v.payload.body });
    if (method === 'feed_changes' && o.failFeedOnceAfter !== undefined && !failed && Number((v.payload.body as any).since_seq) === o.failFeedOnceAfter) {
      failed = true;
      return new Response('', { status: 502 });
    }
    if (method === 'order_lifecycle' && o.failLifecycle) return new Response('', { status: 502 });
    const body = o.answers?.[method] ? o.answers[method]
      : method === 'order_lifecycle'
      ? { ok: true, as_of: '2026-11-04T09:00:00Z', orders: ((v.payload.body as any).documents as any[]).map((d) => o.lifecycle?.[d.name]).filter(Boolean) }
      : method === 'price_projection' && o.prices ? { ok: true, ...o.prices }
      : method === 'health_readiness' ? { ok: true, capabilities: o.capabilities ?? ['catalog_facts', 'listing_title_optional', 'stock_alert_report', 'stock_alert_sync'] }
      : answer(method, v.payload.body as any, o.pageSize, o.feed, o.noTemplateStock);
    if (o.tamper === 'unsigned') return new Response(JSON.stringify({ message: body }), { status: 200 });
    const key = o.tamper === 'wrong_key'
      ? { kid: 'dose.connector.t1', merchant: MERCHANT, scope: 'connector' as const, privateJwk: other.privateJwk as never }
      : await siteKeys.signingKey(MERCHANT, 'connector');
    const refused = o.refuse === method;
    const { envelope: reply } = await signResponse({ site: SITE, merchant: MERCHANT, ok: !refused, body: refused ? { ok: false, error: 'price_changed' } : body, nonce: o.tamper === 'nonce' ? 'not-yours' : v.payload.nonce, siteEpoch: 'e', connectorBuild: 'test' }, key);
    return new Response(JSON.stringify({ message: { signed: true, envelope: reply } }), { status: 200 });
  };
  return { calls, fetchFn };
}

function answer(method: string, body: any, pageSize?: number, feed: any[] = FEED, noTemplateStock?: boolean): any {
  switch (method) {
    case 'feed_changes': {
      const after = feed.filter((c) => c.seq > Number(body.since_seq ?? 0));
      const rows = pageSize ? after.slice(0, pageSize) : after;
      return { ok: true, changes: rows, next_seq: rows.length ? rows[rows.length - 1].seq : Number(body.since_seq ?? 0), has_more: rows.length < after.length };
    }
    case 'stock_sweep':
      return { ok: true, levels: [{ storefront_uid: LISTING, band: 'low', sellable_qty: 3 }, ...(noTemplateStock ? [] : [{ storefront_uid: SHIRT, band: 'in_stock', sellable_qty: 9 }])] };
    case 'price_projection':
      return { ok: true, prices: [{ storefront_uid: LISTING, display_price_minor: 40000, compare_at_price_minor: 42000, purchasable: true }, { storefront_uid: SHIRT, display_price_minor: 620000, purchasable: true }], variant_prices: [{ item_code: 'TST-OXFORD-S-SLIM', display_price_minor: 600000 }] };
    case 'variant_sweep':
      return { ok: true, options: { [SHIRT]: [{ name: 'Size', values: ['S', 'M'] }, { name: 'Fit', values: ['Slim'] }] }, variants: [{ storefront_uid: SHIRT, item_code: 'TST-OXFORD-S-SLIM', values: ['S', 'Slim'], band: 'out', sellable_qty: 0 }, { storefront_uid: SHIRT, item_code: 'TST-OXFORD-M-SLIM', values: ['M', 'Slim'], band: 'in_stock', sellable_qty: 4 }], page: { has_more: false } };
    case 'quote_cart':
      return { ok: true, currency: 'LKR', lines: body.lines.map((l: any) => ({ line_id: l.pack_instance_id ? null : l.line_id, storefront_uid: l.storefront_uid, ...(l.variant ? { variant: l.variant } : {}), qty: l.qty, amount_minor: 40000 * l.qty, pack_instance_id: l.pack_instance_id })), grand_total_minor: 40000 * body.lines[0].qty + 35000, tax_total_minor: 1234, fulfilment: { fee_minor: 35000 } };
    case 'place_order':
      return placed.has(body.storefront_uid) ? { ok: true, idempotent_replay: true, sales_order: 'SAL-ORD-1' } : (placed.add(body.storefront_uid), { ok: true, sales_order: 'SAL-ORD-1', storefront_uid: body.storefront_uid });
    case 'customer_apply':
      return { ok: true, results: [{ result: 'updated', customer_ref: 'CUST-REF-1' }] };
    default:
      return { ok: true };
  }
}

export const make = (fetchFn: typeof fetch, keys = blob(), extra: Partial<StorefrontOptions> = {}) =>
  createStorefrontBackend({ baseUrl: 'http://127.0.0.1:8090', site: SITE, merchant: MERCHANT, channel: 'dose-web', apiKey: 'k', apiSecret: 's', keys, fetch: fetchFn, ...extra });

