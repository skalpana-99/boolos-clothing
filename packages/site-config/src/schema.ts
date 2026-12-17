import { z } from 'zod';

/*
 * The site settings file (site.config.json at the repo root). One per site. It holds facts about the
 * shop, never secret values: secrets are listed by NAME only, and their values live in Railway variables
 * (or a git-ignored .env file locally).
 */

const slug = z.string().regex(/^[a-z][a-z0-9-]{1,38}[a-z0-9]$/, 'lower-case letters, digits and dashes, 3-40 characters');
const envVarName = z.string().regex(/^[A-Z][A-Z0-9_]*$/, 'an environment variable name, like ERP_API_KEY');

export const ENVIRONMENTS = ['demo', 'staging', 'live'] as const;
/** `storefront`: the ERP team's storefront_connector (3 Nov 2026). `mock`: in memory, for local work and demos. */
export const ADAPTERS = ['mock', 'storefront'] as const;
export const SERVICE_IDS = ['web', 'cms', 'db', 'worker', 'cache'] as const;

const environment = z.strictObject({
  /** Which preset this environment started from (infra/presets/<name>.json). */
  preset: z.enum(ENVIRONMENTS),
  /** Public web address. Empty until a domain is attached. */
  webOrigin: z.url().or(z.literal('')).default(''),
  /** Which ports adapter the site uses here. `live` may never use `mock` (checked below). */
  adapter: z.enum(ADAPTERS),
  /** Version of the preset when this environment was made (infra/presets/<name>.json). */
  presetVersion: z.number().int().min(1).default(1),
  /** The services running here (infra/services.json). Editable after creation. */
  services: z.array(z.enum(SERVICE_IDS)).min(1).default(['web', 'cms', 'db']),
});

export const siteConfigSchema = z
  .strictObject({
    $schema: z.string().optional(),
    /** A note for people reading the file (JSON has no comments). Ignored by the code. */
    $comment: z.string().max(500).optional(),
    id: slug,
    displayName: z.string().min(1).max(100).regex(/^[^\u0000-\u001f\u007f]+$/, 'no line breaks or control characters'),
    status: z.enum(['draft', 'active', 'paused', 'archived']).default('draft'),
    /** The template version this site was made from (see CHANGELOG.md). */
    foundationVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    template: z.string().regex(/^[a-z0-9-]+$/).default('standard'),
    locale: z.strictObject({
      country: z.string().regex(/^[A-Z]{2}$/, 'ISO 3166 country code, like LK'),
      currency: z.string().regex(/^[A-Z]{3}$/, 'ISO 4217 currency code, like LKR'),
      language: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/).default('en'),
      timeZone: z.string().min(1),
      /** How prices are written. {{amount}} is the number with two decimals; {{amount_no_decimals}} rounds to whole units. */
      moneyFormat: z.string().regex(/\{\{amount(_no_decimals)?\}\}/, 'must contain {{amount}} or {{amount_no_decimals}}').default('{{amount}}'),
    }),
    look: z.strictObject({
      /** Folder under packages/ui/brands/. */
      brandKit: z.string().regex(/^[a-z0-9-]+$/).default('plain'),
      /** Dev tags: put before every component name, e.g. "co-" gives "co-product-card". Empty: no prefix. */
      devTagPrefix: z.string().regex(/^([a-z0-9]+-)?$/, 'lower-case letters or digits ending in a dash, like co-').default(''),
    }),
    contact: z.strictObject({
      supportEmail: z.email().nullable().default(null),
      supportPhone: z.string().max(30).nullable().default(null),
    }),
    commerce: z.strictObject({
      guestCheckout: z.literal(true).default(true),
      /** `none` = guest checkout only. `email-code` = a 6-digit code sent by email. `password` = accounts (email or mobile + password; reset by email). */
      signIn: z.enum(['none', 'email-code', 'password']).default('none'),
      /** Cash on delivery / bank deposit. Off until the ERP side confirms support. */
      payLater: z.literal(false).default(false),
      fulfilment: z.array(z.enum(['delivery', 'pickup'])).min(1).default(['delivery']),
      /** Order numbers look like TST-10001. */
      orderPrefix: z.string().regex(/^[A-Z]{2,5}$/, '2-5 capital letters').default('ORD'),
    }),
    erp: z
      .strictObject({
        /** The merchant id on the ERP site (`storefront_merchant`). */
        merchant: slug,
        /** The ERP channel the shop sells through. */
        channel: z.string().min(1),
        /**
         * The storefront adapter's feed sync: a timed job inside the shop server that copies the ERP's change feed into
         * the shop's Postgres (DC, 3 Nov 2026). `enabled: false` turns it off (pages then pull from the ERP on read).
         */
        feedSync: z
          .strictObject({
            enabled: z.boolean().default(true),
            intervalSeconds: z.number().int().min(15).max(3600).default(60),
          })
          .prefault({}),
        /**
         * The push queue intake: the sync worker also takes the ERP's changes from an AWS SQS FIFO queue as they
         * happen (sealed and HMAC-signed batches; packages/ports README, "Push queue"). Off by default. The feed sync
         * (the pull) keeps running as the fallback, so push needs `feedSync.enabled`. The queue and keys are env only.
         */
        push: z.strictObject({ enabled: z.boolean().default(false) }).prefault({}),
        /**
         * Show the ERP's promotion names (Pricing Rules / Promotional Schemes, connector `deal_labels`) as badges on
         * product cards and pages, e.g. "2 FOR LKR 2,290". Off by default.
         */
        dealLabels: z.boolean().default(false),
      })
      .nullable()
      .default(null),
    environments: z.partialRecord(z.enum(ENVIRONMENTS), environment),
    /** NAMES of the secrets this site needs. Never values. */
    secrets: z.array(envVarName).default([]),
  })
  .superRefine((cfg, ctx) => {
    if (cfg.environments.live?.adapter === 'mock') {
      ctx.addIssue({ code: 'custom', path: ['environments', 'live', 'adapter'], message: 'the live environment cannot use the mock adapter' });
    }
    for (const [name, env] of Object.entries(cfg.environments)) {
      if (!env) continue;
      if (env.adapter === 'storefront' && !cfg.erp) {
        ctx.addIssue({ code: 'custom', path: ['erp'], message: `environment "${name}" uses the ${env.adapter} adapter, so "erp" must be filled in` });
      }
      if (env.preset !== name) {
        ctx.addIssue({ code: 'custom', path: ['environments', name, 'preset'], message: `environment "${name}" must use the "${name}" preset` });
      }
    }
  });

export type SiteConfig = z.infer<typeof siteConfigSchema>;
export type EnvironmentName = (typeof ENVIRONMENTS)[number];
