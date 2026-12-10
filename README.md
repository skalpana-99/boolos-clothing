# Boolos online shop

Boolos storefront built with Astro, Strapi and the shared commerce layer. Its storefront, demo catalogue and merchant configuration are specific to Boolos.

| Folder or file | What it is |
|---|---|
| `apps/web` | The shop website (Astro, server rendered). |
| `apps/cms` | Strapi 5 CMS for pages, shop copy and product content. |
| `packages/ports` | The only code that talks to the ERP (products, prices, stock, deals, carts, orders). Has a mock adapter. |
| `packages/ui` | Shared components and the brand kit `brands/boolos/tokens.css`. |
| `packages/site-config` | Reads and checks `site.config.json`. |
| `sample-data/` | The Boolos catalogue and product content for the mock adapter. |
| `docs/` | Decisions, contract changes, the dev tag map. |
| `scripts/` | QA and helper scripts (see below). |

## Where data comes from

- **ERP side** (products, variants, prices, compare-at prices, stock bands, deals, delivery fee, orders): set up in the
  ERP, synced by the connector into the shop's Postgres, read by the site through `packages/ports`. Locally the
  mock adapter reads `sample-data/catalogue.json` instead.
- **CMS side** (page copy, menus, footer, banners, size guide, fabric/fit text): Strapi. The Boolos sample content is in
  `apps/cms/seed/test-shop.json`. Built-in storefront copy supports the mock shop when the CMS is offline.
- **Split services**: use `apps/web/Dockerfile.commerce` with `COMMERCE_ROLE=api` or `sync`. The storefront connects to
  the private API through `COMMERCE_URL`. See `.env.example` for service settings and the optional image proxy.

## Run it on this PC

You need Node (version in `.nvmrc`) and pnpm. Install dependencies from the lockfile:

```
pnpm install --frozen-lockfile
```

`.env` holds local secrets (git-ignored; make one with `node scripts/make-env.mjs`). For the mock shop it also needs:

```
APP_ENV=local
PORTS_ADAPTER=mock
SITE_ORIGIN=http://127.0.0.1:4351
MOCK_CATALOGUE=../../sample-data/catalogue.json
```

Start the website (from `apps/web`):

```
node --env-file=../../.env ../../node_modules/astro/bin/astro.mjs dev --port 4351 --host 127.0.0.1
```

Open http://127.0.0.1:4351. Payments use the mock gateway (no real money).

## Checks

| Command | What it checks |
|---|---|
| `cd packages/ports && node --test test/*.test.ts` | Commerce rules: variants, filters, deals (the design's test carts), checkout, sign-in. `connector.test.ts` needs the connector harness running. |
| `cd apps/web && node --env-file=../../.env ../../node_modules/astro/bin/astro.mjs check` | Types in the website. |
| `node --env-file=.env scripts/qa-dev-tags.mjs http://127.0.0.1:4351 [--write]` | Dev tags (debug attributes) on every page, on and off; `--write` updates `docs/dev-tags.md`. |
| `node scripts/smoke-checkout.mjs http://127.0.0.1:4351` | A full mock checkout over HTTP. |

## Rules

See `CLAUDE.md`. In short: only `packages/ports` talks to the ERP; components use brand-kit tokens only; money is whole
minor units; secrets stay in `.env`; every change is a small branch; nothing goes live without a person's sign-off.
