import { createCommerce, type Mailer } from './core/commerce.ts';
import { MemoryStore, type Store } from './core/store.ts';
import { createMockBackend } from './mock/backend.ts';
import { createStorefrontBackend, storefrontKeyService, type StorefrontOptions } from './storefront/backend.ts';
import { MemoryFeedStore, type FeedStore } from './storefront/feed-store.ts';
import { createFeedSync, type FeedSync } from './storefront/sync.ts';
import { createPushQueue, pushQueueSettings, type PushQueue } from './storefront/push-queue.ts';
import { sqsClient } from './storefront/sqs.ts';
import type { MockGateway } from './mock/gateway.ts';
import type { Collection, Deal, DeliveryOption, OrderProgress, Ports } from './contract.ts';
import type { CatalogueItem, CustomerUpsert } from './core/backend.ts';

export * from './contract.ts';
export type { ErpBackend, CatalogueItem, CatalogueVariant, CustomerUpsert } from './core/backend.ts';
export type { Store } from './core/store.ts';
export type { Mailer } from './core/commerce.ts';
export { MemoryStore } from './core/store.ts';
export { clientIp } from './client-ip.ts';
export { createCommerce } from './core/commerce.ts';
export { createStorefrontBackend, storefrontKeyService, variantUid, type StorefrontOptions } from './storefront/backend.ts';
export { MemoryFeedStore, type FeedStore, type SyncRun } from './storefront/feed-store.ts';
export { createFeedSync, type FeedSync } from './storefront/sync.ts';
export { type PushQueue } from './storefront/push-queue.ts';

export interface PortsConfig {
  /** `storefront`: the ERP team's storefront_connector (3 Nov 2026). `mock`: in memory, for local work and demos. */
  adapter: 'mock' | 'storefront';
  /** Which environment this is. The mock adapter refuses to start in `live`. */
  environment: 'demo' | 'staging' | 'live' | 'local' | 'test';
  shopName: string;
  /** The site's public address (SITE_ORIGIN). */
  siteOrigin: string;
  currency: string;
  country: string;
  /** IANA time zone of the shop (site.config locale.timeZone). Default Asia/Colombo. */
  timeZone?: string;
  orderPrefix: string;
  signIn: 'none' | 'email-code' | 'password';
  fulfilmentKinds: ('delivery' | 'pickup')[];
  /** At least 32 characters (env PORTS_SECRET). */
  secret: string;
  store?: Store;
  mailer?: Mailer;
  /** Needed when adapter is `storefront`. */
  storefront?: Omit<StorefrontOptions, 'fetch'>;
  /**
   * Storefront adapter: the feed sync job inside the shop server (site.config.json `erp.feedSync`). `store` is where the
   * feed is kept: the shop's Postgres (PgFeedStore, from '@surge/ports/pg-feed-store') when the shop has one, else memory.
   * Off: pages pull from the ERP on read.
   */
  feedSync?: { enabled: boolean; intervalSeconds: number; store?: FeedStore; log?: (line: Record<string, unknown>) => void };
  /**
   * Storefront adapter, sync worker only: the push queue intake (site.config.json `erp.push`, storefront/push-queue.ts).
   * `env` holds the PUSH_QUEUE_*, PUSH_HMAC_KEYS* and ERP_SEAL_KEYS* variables. Off: no queue call at all.
   */
  push?: { enabled: boolean; env: Record<string, string | undefined>; fetch?: typeof fetch; log?: (line: Record<string, unknown>) => void };
  /** Where "order needs review" alerts go. */
  staffEmail?: string | null;
  /** The names shoppers know products by (by product uid), where they differ from the ERP's: see CommerceOptions. */
  displayNames?: () => Promise<Map<string, string>>;
  /** Mock adapter only: the site's sample catalogue (from MOCK_CATALOGUE) instead of the built-in test shop. */
  mockCatalogue?: { products: CatalogueItem[]; collections: Collection[]; delivery?: DeliveryOption[]; deals?: Deal[] };
}

export interface MockTools {
  gateway: MockGateway;
  /** Emails the mock "sent", newest last. */
  outbox: { to: string; subject: string; text: string }[];
  faults: { catalogue?: boolean; quote?: boolean; place?: boolean; refusePlace?: boolean; customer?: boolean };
  /** Customer upserts the mock ERP received (profile + addresses, never passwords), oldest first. */
  customerUpserts: (CustomerUpsert & { erpRef: string })[];
  /** Order progress the mock ERP reports (by orderId): set one to show a shipped order with a tracking number. */
  progress: Map<string, OrderProgress>;
}

/** Records emails in memory and prints them to the server log (mock and tests only). */
function memoryMailer(outbox: MockTools['outbox']): Mailer {
  return {
    async send(msg) {
      outbox.push(msg);
      if (outbox.length > 50) outbox.shift();
      const masked = msg.to.replace(/^(.).*(@.*)$/, '$1***$2'); // no full addresses in logs
      console.info(`[mail not sent: no SMTP_HOST set] to=${masked} subject="${msg.subject}"`);
    },
  };
}

/** Build the ports for this site. The website calls this once, on the server. */
export function createPorts(cfg: PortsConfig): Ports & { mock?: MockTools; feedSync?: FeedSync; pushQueue?: PushQueue } {
  const adapter: string = cfg.adapter;
  if (adapter !== 'mock' && adapter !== 'storefront') {
    // A leftover PORTS_ADAPTER (the `connector` adapter was removed on 14 Dec) stops here, by name.
    throw new Error(`ports: unknown adapter ${JSON.stringify(adapter)}: PORTS_ADAPTER must be mock or storefront`);
  }
  if (cfg.adapter === 'mock') {
    if (cfg.environment === 'live') throw new Error('ports: the mock adapter can never run in the live environment');
    const outbox: MockTools['outbox'] = [];
    const mock = createMockBackend({ gatewaySecret: `${cfg.secret}:mock-gateway`, catalogue: cfg.mockCatalogue });
    const ports = createCommerce({
      adapter: 'mock',
      backend: mock.backend,
      store: cfg.store ?? new MemoryStore(),
      mailer: cfg.mailer ?? memoryMailer(outbox),
      currency: cfg.currency,
      country: cfg.country,
      ...(cfg.timeZone ? { timeZone: cfg.timeZone } : {}),
      orderPrefix: cfg.orderPrefix,
      shopName: cfg.shopName,
      siteOrigin: cfg.siteOrigin,
      signIn: cfg.signIn,
      fulfilmentKinds: cfg.fulfilmentKinds,
      secret: cfg.secret,
      displayNames: cfg.displayNames,
      exposeDevCodes: true,
    });
    return Object.assign(ports, { mock: { gateway: mock.gateway, outbox, faults: mock.faults, customerUpserts: mock.customerUpserts, progress: mock.progress } });
  }
  if (cfg.adapter === 'storefront' && !cfg.storefront) {
    throw new Error('ports: the storefront adapter needs ERP settings (ERP_BASE_URL, ERP_SITE, ERP_MERCHANT, ERP_CHANNEL, ERP_API_KEY, ERP_API_SECRET, ERP_STOREFRONT_KEYS)');
  }
  if (!cfg.store && (cfg.environment === 'staging' || cfg.environment === 'live')) {
    // Paid orders must survive a restart, and order numbers must never repeat.
    throw new Error('ports: a real ERP in staging/live needs the Postgres store (set SHOP_DATABASE_URL)');
  }
  if (!cfg.mailer && cfg.environment === 'live') throw new Error('ports: live needs a real email service (set SMTP_HOST, e.g. the Resend SMTP server)');
  const outbox: MockTools['outbox'] = [];
  let feedSync: FeedSync | undefined;
  let pushQueue: PushQueue | undefined;
  const sync = cfg.feedSync?.enabled ? cfg.feedSync : null;
  const backend = createStorefrontBackend({ ...cfg.storefront!, ...(sync ? { feedStore: sync.store ?? new MemoryFeedStore() } : {}) });
  if (sync) {
    const intervalMs = sync.intervalSeconds * 1000;
    // A run's time limit is not the interval: a 15 s interval must not cut off a 20 s run (runs never overlap anyway).
    const timeoutMs = Math.max(2 * 60_000, Math.min(intervalMs, 5 * 60_000));
    feedSync = createFeedSync({ store: backend.feedStore, pull: (signal) => backend.pull(signal), intervalMs, timeoutMs, ...(sync.log ? { log: sync.log } : {}) });
  }
  if (cfg.push?.enabled) {
    // Push writes the same store the feed sync keeps; without the feed sync there is no store to share.
    if (!sync) throw new Error('ports: erp.push needs erp.feedSync enabled (the pull stays the fallback)');
    const s = pushQueueSettings(cfg.push.env, cfg.storefront!.merchant);
    pushQueue = createPushQueue({
      client: sqsClient({ queueUrl: s.queueUrl, region: s.region, credentials: s.credentials, ...(cfg.push.fetch ? { fetch: cfg.push.fetch } : {}) }),
      store: backend.feedStore,
      apply: (events, signal) => backend.applyPushed(events, signal),
      keys: storefrontKeyService(cfg.storefront!.keys, cfg.storefront!.merchant),
      merchant: cfg.storefront!.merchant,
      site: cfg.storefront!.site,
      hmacKeys: s.hmacKeys,
      sealKeys: s.sealKeys,
      requireSealed: s.requireSealed,
      ...(cfg.push.log ? { log: cfg.push.log } : {}),
    });
  }
  const ports = createCommerce({
    adapter: 'storefront',
    backend,
    // Shopper state is in memory until the Postgres store lands; see packages/ports/README.md.
    store: cfg.store ?? new MemoryStore(),
    // No email library is approved yet: messages are logged (names only) until SMTP is added.
    mailer: cfg.mailer ?? memoryMailer(outbox),
    currency: cfg.currency,
    country: cfg.country,
    ...(cfg.timeZone ? { timeZone: cfg.timeZone } : {}),
    orderPrefix: cfg.orderPrefix,
    shopName: cfg.shopName,
    siteOrigin: cfg.siteOrigin,
    signIn: cfg.signIn,
    fulfilmentKinds: cfg.fulfilmentKinds,
    secret: cfg.secret,
    staffEmail: cfg.staffEmail ?? null,
    displayNames: cfg.displayNames,
    exposeDevCodes: false,
  });
  return Object.assign(ports, feedSync ? { feedSync } : {}, pushQueue ? { pushQueue } : {});
}
