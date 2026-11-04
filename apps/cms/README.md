# apps/cms: the CMS

This is **Strapi 5**, a CMS (content management system). Editors log in to its admin screen and change the shop's pages, menus, footer and product text. They do not touch code.

Prices, stock and orders are not here. They come from the ERP through `packages/ports`. This CMS holds only words and photos.

The database is always Postgres.

Commands (in this folder): `pnpm develop`, `pnpm build`, `pnpm start`. The admin screen is at `/admin`.

## Content types

A **content type** is a kind of record. A **single type** has exactly one record. A **collection type** has many. A **component** is a reusable group of fields.

Single types (one record each, no draft step):

| Type | What an editor uses it for |
|---|---|
| Site settings | Shop name, tagline and logo. |
| Navigation | The links in the header (label and address). |
| Footer | Footer text and columns of links. |
| Announcement bar | A short message above the header (for example a sale). Has an on/off switch. |
| Order page words | What the order page says for each order status and tracking step ("On its way", "Delivered", "Sent" before a date), and the line under the status (the confirmed one names how the shop gets in touch). The ERP sends only codes and dates. An empty field uses the shop's default (`apps/web/src/lib/order-copy.ts`). |

Collection types:

| Type | Draft and publish? | What an editor uses it for |
|---|---|---|
| Page | yes | A page built from blocks. The page with slug `home` is the home page. Also has SEO fields. |
| Policy | yes | Delivery, returns, privacy and terms pages. Shown at `/policies/<slug>`. |
| Product story | no | The marketing half of one product: tagline, long description, facts (for example Fabric and Fit), feature tiles, the photo gallery, a pre-order note and SEO. Name, price, stock and sizes always come from the ERP. Pick the product from the list (the shop's own products); a new story starts with the product's ERP photos in its gallery. In the gallery, hide an ERP photo, drag photos into the order you want, or add your own uploads; the first photo shown is the main one, and a new ERP photo appears at the end by itself. A product without a story shows its ERP text and photos. |

Blocks an editor can add to a Page (a "dynamic zone", a list of blocks in any order):

| Block | What it shows |
|---|---|
| Hero | Big heading, text, button and image. |
| Text | A heading and paragraphs (leave an empty line between paragraphs). |
| Product grid | Products from the shop. Optional collection handle and a limit (1 to 48, default 8). |
| Call to action band | A line of text and a button. |
| FAQ | Questions and answers. |

Shared components: Link, Link column, FAQ item, SEO (meta title up to 70 characters, description up to 160).

## Sample content (the seed)

The file `seed/test-shop.json` holds sample content for the Test Shop. On every start the CMS reads it and fills in what is missing.

- `SEED_ON_BOOT=true` turns seeding on. `false` turns it off.
- `SEED_DATASET` picks the file in `seed/` (default `test-shop`). It must be a plain name with lower-case letters, digits and dashes.
- It only fills an **empty** CMS. A single type is created only if it has no record. A collection (pages, policies) is filled only if it has no entries. Anything an editor already made is left alone.

## Who can read the content

The public role reads nothing: on every start the CMS takes every content permission away from it. The website reads with Strapi's **Read Only** API token (Settings > API Tokens), given to it as `CMS_TOKEN`. This matters because a public find on a draft-and-publish type also answers `?status=draft`, so drafts would be readable by anyone. On Railway the token is a variable on the website service (from the vault). Locally, create a Read Only token in your local Strapi and set `CMS_TOKEN` for the website; without it the website shows its built-in wording. Nobody can write without logging in.

## The product picker

The Product story's product field is a custom field (`global::product`, `src/admin/components/ProductPicker.jsx`). It lists the shop's products by name, from `GET /api/shop-products`, which the CMS reads from the website (`/api/cms/products`, protected by `CMS_REFRESH_SECRET`; the website's address is the origin of `WEB_REFRESH_URL`). On save the CMS fills in the product's name and handle, refuses a product the shop doesn't have, and gives a new story its ERP photos. `SHOP_PUBLIC_URL` (the website's public address) lets the admin show the product's photos.

In golden the story's gallery, words, facts, tiles and SEO show on the product page. Product cards and the basket still show the ERP's own photos (Comfort Outlet also applies the story's gallery there, in its `lib/content-images.ts`).

## Site speed

A local plugin (`src/plugins/site-speed`, switched on in `config/plugins.js`) adds **Site speed** to the side menu: Google PageSpeed Insights (Lighthouse) scores for the shop's pages, on mobile and desktop. Per page it shows the latest scores as gauges, Core Web Vitals marked Good, Needs improvement or Poor (from real visitors when Google has the data, otherwise from the lab test, and it says which), the failing checks under "To improve", a performance trend, and every past run with a link to its full report and a "New check" link to pagespeed.web.dev.

- **Pages** come from the shop's sitemap (`<website>/sitemap.xml`, the website being the origin of `WEB_REFRESH_URL`, asked with `CMS_REFRESH_SECRET`). Only these public addresses are sent to Google; no customer data.
- **Daily pages:** tick them in the page's "Daily pages" section and Save. They are kept in Strapi's plugin store. With none ticked the scheduled check doesn't run.
- **Schedule:** every 15 minutes the CMS looks whether the last check is older than `SITE_SPEED_INTERVAL_HOURS`; if so it checks the daily pages. With several CMS instances only one checks at a time (a Postgres advisory lock).
- **Run now** asks which pages to check this time (the daily pages are ticked to start with). It is refused when switched off, with no key, with no pages chosen, while a check runs, or within 2 minutes of the last one.
- Each page is checked on mobile, then desktop, one call at a time, 5 s apart, at most 120 s per call. A failed call is kept as a failed row and the check carries on.
- **Storage:** two plain Postgres tables the plugin creates on start, `site_speed_runs` (one row per page, device and run) and `site_speed_reports` (each run's full report, gzipped; the newest 60 per page and device are kept, the score rows stay). They are not content types, so they don't show in the Content Manager.
- **Full report:** opens in a new tab in Lighthouse's own viewer (`server/lighthouse-report/standalone.js`, Lighthouse 13.5.0, Apache-2.0). The admin asks for a one-time link that works once, within 60 seconds; the report page has its own strict Content-Security-Policy (only its own scripts, by nonce).
- **Who can see it:** two permissions, "See site speed results" (`plugin::site-speed.read`) and "Run checks and choose the daily pages" (`plugin::site-speed.run`), under Settings > Roles > Plugins > Site speed. Super Admin has both by itself. No other role gets them automatically (Strapi's default roles are Super Admin, Editor and Author): tick them for the roles that should have them.

Settings (in `.env`, read on start):

- `SITE_SPEED_MODE`: `off` (default) or `on`.
- `PSI_API_KEY`: a Google PageSpeed Insights API key. Checks are off unless the mode is on and a key is set. The key is never logged, stored or shown.
- `SITE_SPEED_INTERVAL_HOURS`: how often the daily pages are checked (default 24).

Tests: `pnpm test` in this folder (`test/site-speed.test.js`, Node's own test runner). They never call Google. The database tests use the Postgres in `TEST_DATABASE_URL` (as the ports tests) in their own schema, and are skipped when it is not set or can't be reached.


## The publish ping

When content is created, changed, deleted, published or unpublished, the CMS sends a POST to the website at `WEB_REFRESH_URL`, with the secret `CMS_REFRESH_SECRET` in the `x-cms-secret` header. The website clears its content cache, so the change shows at once. Several saves in a row (a publish touches both draft and published copies) become one ping, sent after 300 ms.

If `WEB_REFRESH_URL` or `CMS_REFRESH_SECRET` is missing, the CMS logs a warning. The website then shows changes only when its cache runs out (60 seconds by default).

## No calls home

Telemetry is off (`STRAPI_TELEMETRY_DISABLED=true` and `telemetryDisabled` in `package.json`). Update checks are off (`logger.updates.enabled=false` in `config/server.js`). The admin never opens a browser by itself.

## Environment variables

See `.env.example`. The main ones:

- Database: `DATABASE_URL` (used first when set, for example on Railway), or `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USERNAME`, `DATABASE_PASSWORD`.
- Secrets: `APP_KEYS` (four values, comma separated), `API_TOKEN_SALT`, `ADMIN_JWT_SECRET`, `TRANSFER_TOKEN_SALT`, `JWT_SECRET`, `ENCRYPTION_KEY`.
- `HOST`, `PORT` (default 1337), `PUBLIC_URL`, `IS_PROXIED` for running behind a proxy.
- `WEB_REFRESH_URL`, `CMS_REFRESH_SECRET`, `SEED_ON_BOOT`, `SEED_DATASET`.

On the host (outside Docker) use `PORT=4337`, because Windows reserves 1337 on this PC.

## How to add a new block type

1. Make the schema: a new JSON file in `src/components/blocks/`, for example `src/components/blocks/quote.json`. Copy `cta-band.json` and change the fields.
2. Add it to the Page's block list: in `src/api/page/content-types/page/schema.json`, add `"blocks.quote"` to the `components` list of the `blocks` field.
3. Draw it: write a component in `packages/ui/components/` and add a `case 'blocks.quote':` to `packages/ui/components/Blocks.astro`.

Blocks the site does not know are skipped, so step 3 is what makes the block appear. Restart the CMS after changing a schema.
