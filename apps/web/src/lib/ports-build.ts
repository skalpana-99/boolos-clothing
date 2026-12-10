import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPorts, type FeedSync, type MockTools, type Ports } from '@surge/ports';
import { PgStore } from '@surge/ports/pg-store';
import { PgFeedStore } from '@surge/ports/pg-feed-store';
import { env } from './env.ts';
import { smtpMailer } from './mailer.ts';
import { storyTitles } from './story-titles.ts';
import { countryAlpha3, site } from './site.ts';

/*
 * Builds the ports that talk to the ERP (or the mock). Used in two places: the web server itself when it runs on its
 * own (no COMMERCE_URL: local, tests), and the private commerce service (commerce/server.ts) when the shop is split.
 * Only this file and packages/ports hold ERP settings and keys.
 */

/** The mock adapter's test helpers, as calls that also work across the network (commerce service). */
export interface DevTools {
  /** Emails the mock "sent" to this address (lower case), newest last. */
  outbox(to: string): Promise<{ to: string; subject: string; text: string }[]>;
  /** The mock payment page's details for a payment, or null if unknown or altered. */
  describe(ref: string, cv: string): Promise<{ amount: string; currency: string; description: string; returnUrl: string } | null>;
  /** The tester's Pay or Decline: sends the signed notice and gives the address to return the shopper to, or null. */
  settle(ref: string, cv: string, outcome: 'paid' | 'declined'): Promise<string | null>;
}

export type BuiltPorts = Ports & { dev?: DevTools; feedSync?: FeedSync };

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
  return { ...erp, merchant: cfg.erp!.merchant, channel: cfg.erp!.channel, dealLabels: cfg.erp!.dealLabels, allowedPaymentOrigins: paymentOriginsFor(erp.baseUrl) };
}

/** The site's sample catalogue for the mock adapter (MOCK_CATALOGUE), read once. */
function mockCatalogue() {
  if (env.portsAdapter !== 'mock' || !env.mockCatalogue) return undefined;
  return JSON.parse(readFileSync(resolve(process.cwd(), env.mockCatalogue), 'utf8'));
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

function devTools(mock: MockTools): DevTools {
  return {
    async outbox(to) {
      return mock.outbox.filter((m) => m.to === to);
    },
    async describe(ref, cv) {
      const info = mock.gateway.describe(ref, cv);
      return info ? { amount: String(info.amount), currency: info.currency, description: info.description, returnUrl: info.returnUrl } : null;
    },
    async settle(ref, cv, outcome) {
      const info = mock.gateway.describe(ref, cv);
      if (!info) return null;
      const notice = mock.gateway.makeNotice(ref, outcome);
      if (notice) mock.gateway.receive(notice);
      return info.returnUrl;
    },
  };
}

export function buildPorts(): BuiltPorts {
  const cfg = site();
  const mailer = smtpMailer();
  const ports = createPorts({
    adapter: env.portsAdapter,
    environment: env.appEnv,
    shopName: cfg.displayName,
    siteOrigin: env.siteOrigin,
    currency: cfg.locale.currency,
    country: countryAlpha3(),
    timeZone: cfg.locale.timeZone,
    orderPrefix: cfg.commerce.orderPrefix,
    signIn: cfg.commerce.signIn,
    fulfilmentKinds: cfg.commerce.fulfilment,
    secret: env.portsSecret,
    // Shopper state in the site's Postgres when SHOP_DATABASE_URL is set (required for connector mode), else in memory.
    ...(env.shopDatabaseUrl ? { store: new PgStore({ connectionString: env.shopDatabaseUrl, ssl: env.shopDatabaseSsl }) } : {}),
    staffEmail: cfg.contact.supportEmail,
    // Shoppers only ever see a product's Product story title (when set): order lines and stock messages use it too.
    displayNames: storyTitles,
    ...(mailer ? { mailer } : {}),
    ...(env.portsAdapter === 'connector' ? { erp: connectorSettings(cfg) } : {}),
    ...(env.portsAdapter === 'mock' ? { mockCatalogue: mockCatalogue() } : {}),
    ...(env.portsAdapter === 'storefront' ? { storefront: storefrontSettings(cfg), feedSync: feedSyncSettings(cfg) } : {}),
  }) as Ports & { mock?: MockTools; feedSync?: FeedSync };
  return Object.assign(ports, ports.mock ? { dev: devTools(ports.mock) } : {});
}
