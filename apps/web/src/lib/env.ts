/*
 * Every environment variable the website reads, in one place. Values come from Railway variables,
 * docker compose, or a git-ignored .env file. See .env.example at the repo root.
 */
function read(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') throw new Error(`Missing environment variable ${name} (see .env.example)`);
  return v;
}

/** Set on the commerce and sync-worker services (api | sync): they run the ports, so the web-only secrets are not needed. */
const commerceRole = process.env.COMMERCE_ROLE ?? '';
/** Set on the web server when the shop is split: the private commerce service's address. */
const commerceUrl = (process.env.COMMERCE_URL ?? '').replace(/\/+$/, '');

export const env = {
  commerceRole,
  commerceUrl,
  /** Shared secret between the web server and the commerce service. Required on both when the shop is split. */
  commerceSecret: commerceUrl || commerceRole === 'api' ? read('COMMERCE_SECRET') : '',
  /** demo | staging | live | local | test */
  appEnv: read('APP_ENV', 'local') as 'demo' | 'staging' | 'live' | 'local' | 'test',
  /** mock | storefront (the ERP team's storefront_connector) | connector (our own, until it is retired) */
  portsAdapter: read('PORTS_ADAPTER', 'mock') as 'mock' | 'connector' | 'storefront',
  /** Signs the shopper's session cookie. 32+ characters. */
  sessionSecret: commerceRole ? '' : read('SESSION_SECRET'),
  /** Signs order links and sign-in codes inside the ports. 32+ characters. */
  portsSecret: commerceUrl ? '' : read('PORTS_SECRET'),
  /** Where the server reads the CMS (inside Docker: http://cms:1337). */
  cmsUrl: read('CMS_URL', 'http://127.0.0.1:4337').replace(/\/+$/, ''),
  /** Optional read-only Strapi API token. Content is public-read, so this can be empty. */
  cmsToken: process.env.CMS_TOKEN ?? '',
  /** Shared with the CMS: lets Strapi tell the website to clear its content cache on publish. */
  cmsRefreshSecret: commerceRole ? '' : read('CMS_REFRESH_SECRET'),
  /** Seconds the website keeps content before asking Strapi again. */
  cmsCacheSeconds: Number(process.env.CMS_CACHE_SECONDS ?? 60),
  /** Public address of the site, used for absolute links (return URLs, sitemap). */
  /**
   * How many proxies in front of the site append to X-Forwarded-For and are trusted (1 on Railway; 0 locally and in
   * compose). The shopper's IP, for the per-IP limit on link emails, is that many entries from the right; with 0 the
   * header is ignored (anyone can send it) and the connection's address is used.
   */
  trustedProxyHops: Math.max(0, Math.min(5, Number(process.env.TRUSTED_PROXY_HOPS ?? 0) || 0)),
  siteOrigin: read('SITE_ORIGIN', 'http://127.0.0.1:4321').replace(/\/+$/, ''),
  /** Connector adapter only: the ERP and this site's signing keys (secrets). */
  erp: () => ({
    baseUrl: read('ERP_BASE_URL'),
    site: read('ERP_SITE'),
    apiKey: read('ERP_API_KEY'),
    apiSecret: read('ERP_API_SECRET'),
    signingKeys: read('ERP_SIGNING_KEYS'),
  }),
  /** Storefront adapter only: the ERP and this site's key blob (platform private keys + the connector's public key). */
  storefront: () => ({
    baseUrl: read('ERP_BASE_URL'),
    site: read('ERP_SITE'),
    apiKey: read('ERP_API_KEY'),
    apiSecret: read('ERP_API_SECRET'),
    keys: read('ERP_STOREFRONT_KEYS'),
  }),
  /**
   * Where the ERP may send the shopper's browser for payment (PAYable's SDK hosts). Comma separated.
   * Outside live, a local test ERP (the connector harness) is allowed too.
   */
  paymentOrigins: (process.env.PAYMENT_ORIGINS ?? 'https://ipgsdk.payable.lk,https://sandboxipgsdk.payable.lk').split(',').map((s) => s.trim()).filter(Boolean),
  /** Postgres for shopper state (schema "shop"). Empty = in memory (fine for the mock, lost on restart). */
  shopDatabaseUrl: process.env.SHOP_DATABASE_URL ?? '',
  shopDatabaseSsl: process.env.SHOP_DATABASE_SSL === 'true',
  /**
   * Outgoing email over SMTP (Mailpit locally, Resend's SMTP live). Empty SMTP_HOST = no email service: the mock keeps
   * an in-memory outbox, and live refuses to start.
   */
  smtp: {
    host: process.env.SMTP_HOST ?? '',
    port: Number(process.env.SMTP_PORT ?? 1025),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER ?? '',
    /** Secret: for Resend, the API key. */
    pass: process.env.SMTP_PASS ?? '',
    from: process.env.MAIL_FROM ?? '',
  },
  /**
   * The shared Umami. Both empty = no analytics tag at all. ANALYTICS_URL is where BROWSERS load the tracker from
   * (http(s) only); the website id comes from `node scripts/analytics.mjs add-site <id>`.
   */
  analytics: (() => {
    const url = (process.env.ANALYTICS_URL ?? '').replace(/\/+$/, '');
    const websiteId = process.env.ANALYTICS_WEBSITE_ID ?? '';
    const ok = /^https?:\/\/[^\s"'<>]+$/.test(url) && /^[0-9a-f-]{36}$/i.test(websiteId);
    return ok ? { url, websiteId } : null;
  })(),
  /** Path of the site settings file. */
  siteConfigPath: read('SITE_CONFIG', '../../site.config.json'),
  /** Mock adapter only: a JSON sample catalogue (products, collections, delivery) to use instead of the built-in test shop. */
  mockCatalogue: process.env.MOCK_CATALOGUE ?? '',
};

export const isSecureOrigin = () => env.siteOrigin.startsWith('https://');
