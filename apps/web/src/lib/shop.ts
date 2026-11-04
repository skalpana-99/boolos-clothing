import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPorts, type FeedSync, type Ports, type MockTools } from '@surge/ports';
import { PgStore } from '@surge/ports/pg-store';
import { PgFeedStore } from '@surge/ports/pg-feed-store';
import { env } from './env.ts';
import { smtpMailer } from './mailer.ts';
import { withContentImages } from './content-images.ts';
import { countryAlpha3, site } from './site.ts';

/*
 * The one ports instance for this server. Pages and API routes import `shop()` and never talk to
 * the ERP any other way (house rule: packages/ports is the only code that knows about the ERP).
 */
let instance: (Ports & { mock?: MockTools; feedSync?: FeedSync }) | null = null;

function paymentOriginsFor(baseUrl: string) {
  const origin = new URL(baseUrl).origin;
  const local = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
  // A local test ERP (the connector harness) serves its own stand-in payment page; never allowed in live.
  return [...env.paymentOrigins, ...(local && env.appEnv !== 'live' ? [origin] : [])];
}

function connectorSettings(cfg: ReturnType<typeof site>) {
  const erp = env.erp();
  return { ...erp, merchant: cfg.erp!.merchant, channel: cfg.erp!.channel, allowedPaymentOrigins: paymentOriginsFor(erp.baseUrl) };
}

function storefrontSettings(cfg: ReturnType<typeof site>) {
  const erp = env.storefront();
  return { ...erp, merchant: cfg.erp!.merchant, channel: cfg.erp!.channel, allowedPaymentOrigins: paymentOriginsFor(erp.baseUrl) };
}

/** The site's sample catalogue for the mock adapter (MOCK_CATALOGUE), read once. */
function mockCatalogue() {
  if (env.portsAdapter !== 'mock' || !env.mockCatalogue) return undefined;
  return JSON.parse(readFileSync(resolve(process.cwd(), env.mockCatalogue), 'utf8'));
}

export function shop(): Ports & { mock?: MockTools; feedSync?: FeedSync } {
  if (instance) return instance;
  const cfg = site();
  const mailer = smtpMailer();
  instance = withContentImages(createPorts({
    adapter: env.portsAdapter,
    environment: env.appEnv,
    shopName: cfg.displayName,
    siteOrigin: env.siteOrigin,
    currency: cfg.locale.currency,
    country: countryAlpha3(),
    orderPrefix: cfg.commerce.orderPrefix,
    signIn: cfg.commerce.signIn,
    fulfilmentKinds: cfg.commerce.fulfilment,
    secret: env.portsSecret,
    // Shopper state in the site's Postgres when SHOP_DATABASE_URL is set (required for connector mode), else in memory.
    ...(env.shopDatabaseUrl ? { store: new PgStore({ connectionString: env.shopDatabaseUrl, ssl: env.shopDatabaseSsl }) } : {}),
    staffEmail: cfg.contact.supportEmail,
    ...(mailer ? { mailer } : {}),
    ...(env.portsAdapter === 'connector' ? { erp: connectorSettings(cfg) } : {}),
    ...(env.portsAdapter === 'mock' ? { mockCatalogue: mockCatalogue() } : {}),
    ...(env.portsAdapter === 'storefront' ? { storefront: storefrontSettings(cfg), feedSync: feedSyncSettings(cfg) } : {}),
  }));
  return instance;
}

/** The feed sync job (site.config.json erp.feedSync), keeping the feed in the shop's Postgres when it has one. */
function feedSyncSettings(cfg: ReturnType<typeof site>) {
  const fs = cfg.erp!.feedSync;
  const store = env.shopDatabaseUrl
    ? new PgFeedStore({ connectionString: env.shopDatabaseUrl, ssl: env.shopDatabaseSsl, lockName: env.storefront().site })
    : undefined;
  // One JSON line per failed or slow run, in the server log. Never a key, a body or a shopper's data.
  const log = (line: Record<string, unknown>) => console.warn(JSON.stringify(line));
  return { enabled: fs.enabled, intervalSeconds: fs.intervalSeconds, ...(store ? { store } : {}), log };
}

/**
 * Start the feed sync job, once. Called from the middleware on the first request the server gets, which is the health
 * check (/livez) seconds after boot. Never awaited by a request; a shop without the job does nothing here.
 */
let started = false;
export function startBackgroundJobs(): void {
  if (started) return;
  started = true;
  try {
    shop().feedSync?.start();
  } catch (err) {
    console.error(JSON.stringify({ event: 'background_jobs_not_started', error: err instanceof Error ? err.message : String(err) }));
  }
}
