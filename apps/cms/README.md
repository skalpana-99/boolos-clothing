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
| Site settings | Shop name, tagline, logo, and the shop's WhatsApp and phone numbers as shown (`+94 77 287 2626`). Wording in the header, footer and help card uses `{whatsapp}` and `{phone}` for them, and a link written as `whatsapp` opens a chat with the WhatsApp number (`whatsapp:Some words` starts the chat with those words). |
| Header and phone menu | The menu items (label, link, optional second part such as "Up to 50% off" shown on its own line on phones, each part with its own colour, optional sub-links that make it a dropdown), the search box wording, the Account and Cart labels, and the phone menu's title and extra links (Account, Track order, Size guide, WhatsApp). The phone menu shows the same menu items. The cart count comes from the shop. |
| Footer | Service links (label, line under it, link, opens in a new tab), text, link columns, the Visit us heading, address and legal lines (one line each), opening hours (days, time). |
| Announcement bar | Scrolling messages above the header (for example a sale), each with an optional link, and an on/off switch. |
| Help card | The "Need help?" card (heading, text, link). One entry: pages that show the card all show this. |
| Basket words | The fixed words of the basket panel and basket page: titles, empty-basket messages and buttons, labels, the delivery and payment notes. Amounts, savings and deal messages come from the shop; checkout's words are still in the website. |
| Brand colours | The shop's main colours (text, background, muted text, lines, buttons, button text, sale, sand, steel, dark grey, text on dark), picked or typed as hex (`#RRGGBB`) with Strapi's colour picker. Each one replaces the brand kit's colour on every page; an empty one keeps the kit's. Checked as `#RRGGBB` on save and again by the website before it reaches the CSS. |
| Order page words | What the order page says for each order status and tracking step ("On its way", "Delivered", "Sent" before a date), and the line under the status (the confirmed one names how the shop gets in touch). Also the thank-you part shown once when the shopper arrives from checkout: its heading, the line saying where updates go (`{email}`), "What happens next" and three steps (the third uses `{days}`, the delivery estimate, and is left out when there is none). The ERP sends only codes and dates. An empty field uses the shop's default (`apps/web/src/lib/order-copy.ts`). |

Collection types:

| Type | Draft and publish? | What an editor uses it for |
|---|---|---|
| Page | yes | A page built from blocks, in any order (drag to reorder). The page with address (slug) `home` is the home page; any other page shows at `/pages/<address>` (FAQ, size guide, contact, track order and about are pages; Innerwear Deals still has its own file in the website, which wins). The address cannot change once the page is saved: rename the title instead, or make a new page and add a redirect. An optional main heading for screen readers and search engines is used when no Page header or Intro block gives one. Also has SEO fields. |
| Policy | yes | Delivery, returns, privacy and terms pages, shown at `/policies/<address>`; the address cannot change once saved. Title (the big heading and the breadcrumb), intro, an optional note above the text (today the draft wording note), sections (a heading and its text: an empty line between paragraphs, lines starting with `- ` for bullets or `1. ` for a numbered list, `**bold**` and `[link](/address)` inside), whether the Need help? card shows beside the text, and SEO. |
| Product story | no | The marketing half of one product: a title of its own (when set, shoppers only ever see this name: product pages, lists, search, the basket, checkout messages, and the order page and history, whose lines are named when the order is placed; empty keeps the ERP name; the ERP itself keeps its own item name), tagline, long description, facts (for example Fabric and Fit), feature tiles, the photo gallery, a pre-order note and SEO. Price, stock and sizes always come from the ERP (productName is filled in from the ERP as a reference). Pick the product from the list (the shop's own products); a new story starts with the product's ERP photos in its gallery. In the gallery, hide an ERP photo, drag photos into the order you want, or add your own uploads; the first photo shown is the main one, and a new ERP photo appears at the end by itself. A product without a story shows its ERP text and photos. |
| Collection settings | no | The words around one ERP collection page (`/collections/<handle>`), one entry per collection (picked from the ERP's list): title, intro, breadcrumb links, the deal shown as a strip above the grid, the default sort, extra filters (brand, men/women, discount), a top bar (text, and facts where `{count}` becomes the number of products) and category tabs (each an ERP category with its label; the counts come from the shop, a tab with no products is hidden). A collection without settings shows its ERP name and description. The product page's breadcrumb uses these titles too. |
| Category settings | no | How one ERP category is shown, one entry per category (picked from the ERP's list): the name shown, and a tile photo with its alt text. Category tiles use these when a tile has no name or photo of its own (else the ERP name and the photo of the biggest saving); the product page breadcrumb uses the name. |

Blocks an editor can add to a Page (a "dynamic zone", a list of blocks in any order):

| Block | What it shows |
|---|---|
| Banners | One offer tile across the width, or two side by side (stacked on phones if chosen). Each: eyebrow, headline (a line break makes a second line), text, button, link, colour (ink or sand). |
| Quick links | Up to 8 bordered buttons; one can be highlighted. |
| Product grid | Products from the shop. **By hand**: pick the products. **Automatic**: an ERP collection and category, on sale only, at least X% off, a sort (newest, price, biggest discount, random) and how many (1 to 24). Random: each visitor's browser shuffles up to 24 matching products and keeps that order for 30 minutes in the tab. Prices, stock and deals always come from the shop. |
| Category tiles | Tiles for ERP categories within a collection; name, colour, own photo and link are optional. The "up to X% off" badge, the number of styles and the fallback photo (the biggest saving) come from the shop. |
| Trust strip | Numbered cells with an icon, title and line. |
| Wide image | One full-width photo. |
| Intro | Eyebrow, heading, paragraphs and up to 3 buttons. The first Intro on a page is its main heading. |
| Text | A heading and paragraphs (leave an empty line between paragraphs; lists as in policies). |
| FAQ | A heading and its questions and answers (one block per group). Their answers also go to search engines as FAQ data. |
| Small print | One short line in small capitals. |
| Page header | The page title as the big heading, with an intro, a breadcrumb (on or off, with an optional shorter name), a line under it, and on the size guide a button to each size table on the page. When a page has one, it is the main heading. |
| Size table | One size chart: heading, intro, a shop link and the table (one row per line, cells split by `\|`, the first row the headings). Its product type (for example `vests`) is its place on the page (`#vests`), and product pages of that type show it in their size guide popup: the size guide page is the one place the charts are kept. |
| Contact cards | Up to 4 cards: WhatsApp (the shop's number and a chat link), an address with a link, opening hours (one `days \| times` row per line). |
| Contact form | The labels, button, side link and thank-you note of the message form. The fields and their checks stay in the website (`apps/web/src/lib/page-forms.ts`); messages are not sent anywhere yet. |
| Track order form | The labels, button, not-found note and WhatsApp link of the order lookup (`{number}` in the WhatsApp message becomes the order number typed). The lookup itself is the shop's. |
| Help card | The shared Need help? card. Set "beside", it sits to the right of the Text, FAQ and Note blocks just before it on wide screens. |
| Note | One short grey paragraph, for example a closing note. |
| Deal sections | Every deal running now, one numbered section each, with a sort control. Deal names, prices, end dates and products come from the shop; the block holds the sort label and note, the "Until" word, the pack note, the empty text and a "Shop all" link per deal (picked from the ERP's deals). The Page header block's "deal count" shows how many deals are running. |

Shared components: Banner, Quick link, Product, Category tile, Trust item, Link, Link column, FAQ item, Contact card, Policy section, SEO (meta title up to 70 characters, description up to 160), and for the shared entries: Menu item, Extra link, Service link, Announcement message, Opening hours, and **Colour**: a brand colour by name (text, background, muted-text, lines, buttons, button-text, sale, sand, steel, dark-grey, text-on-dark: the Brand colours fields, which the editor shows with the same plain labels) or a colour of your own from the colour picker (`#RRGGBB`); your own colour wins when set, and leaving both empty keeps the usual colour. The website turns it into the brand colour's variable or the checked hex, never anything else.

Links typed in the shared entries must start with `/` (a page on this site), `#`, `http(s)://`, `mailto:` or `tel:`, or be `whatsapp`; anything else is left out by the website. If the CMS has never answered, the website shows no announcement bar, help card or footer wording, a header with the logo, search, Account and Cart only, and a basket with only the words needed to buy.

The collection and category fields are a custom field (`global::catalogue`, `src/admin/components/CataloguePicker.jsx`) listing the ERP's collections or categories by name, from the same admin-only list as the product picker. Collections and categories are made in the ERP, never in Strapi.

## Sample content (the seed)

The file `seed/test-shop.json` holds sample content for the Test Shop. On start the CMS fills an empty CMS from it, **once**: a marker in Strapi's store remembers it, so content an editor deletes doesn't come back on the next start.

- On live (`NODE_ENV=production`) it is **off** unless `SEED_ON_BOOT=true`, so a fresh live CMS never shows sample content by accident. Elsewhere it is on unless `SEED_ON_BOOT=false`.
- `SEED_DATASET` picks the file in `seed/` (default `test-shop`). It must be a plain name with lower-case letters, digits and dashes.
- It only fills an **empty** CMS. Anything an editor already made is left alone.
- Single types, pages and policies (pages and policies go by address): a missing one is added, and one **no person has edited yet** is replaced with the file's version (edited means saved in the admin by a person; Strapi then records who, in `updatedBy`). When `SEED_VERSION` in `src/index.js` goes up this runs once more, so a CMS that already has the old sample content gets the new (version 2: the home and about pages as blocks; version 3: the parts on every page, FAQ, size guide, contact, track order and the four policies). The first sample policies (delivery, returns, privacy) are removed when untouched.
- A sample photo is written as `{ "seedFile": "<name>" }` (a file in `seed/images/`); it is uploaded once and found again by name after that.

## Who can read the content

The public role reads nothing: on every start the CMS takes every content permission away from it. The website reads with Strapi's **Read Only** API token (Settings > API Tokens), given to it as `CMS_TOKEN`. This matters because a public find on a draft-and-publish type also answers `?status=draft`, so drafts would be readable by anyone. On Railway the token is a variable on the website service (from the vault). Locally, create a Read Only token in your local Strapi and set `CMS_TOKEN` for the website; without it the website shows its built-in wording. Nobody can write without logging in.

## The product picker

The Product story's product field is a custom field (`global::product`, `src/admin/components/ProductPicker.jsx`). It lists the shop's products by name, from `GET /shop-products/list`, an admin route (signed-in admins only), which the CMS reads from the website (`/api/cms/products`, protected by `CMS_REFRESH_SECRET`; the website's address is the origin of `WEB_REFRESH_URL`). On save the CMS fills in the product's name and handle, refuses a product the shop doesn't have, and gives a new story its ERP photos. `SHOP_PUBLIC_URL` (the website's public address) lets the admin show the product's photos.

## Login branding

`src/admin/app.jsx`: the Comfort Outlet login (steel-blue background, glass card, the shop's black button, "Built and supported by Surge") and a light and dark switch in the signed-in admin, in the same way as THP's admin. Admin bundle only; rebuild the admin after changing it.

## Site speed

A local plugin (`src/plugins/site-speed`, switched on in `config/plugins.js`) adds **Site speed** to the side menu: Google PageSpeed Insights (Lighthouse) scores for the shop's pages, on mobile and desktop. At the top, **Daily pages** (collapsed; "Choose pages" opens it), then a **month filter** (when there is more than one month). Checks are grouped by day: each day shows the pages checked and their average scores on mobile and desktop; "Show pages" lists each page's scores, and "Full report" opens the page's card. The card shows the latest scores as gauges, Core Web Vitals marked Good, Needs improvement or Poor (from real visitors when Google has the data, otherwise from the lab test, and it says which), the failing checks under "To improve", a performance trend, and every past run with a link to its full report and a "New check" link to pagespeed.web.dev.

- **Pages** come from the shop's sitemap (`<website>/sitemap.xml`, the website being the origin of `WEB_REFRESH_URL`, asked with `CMS_REFRESH_SECRET`). Only these public addresses are sent to Google; no customer data.
- **Daily pages:** tick them in the page's "Daily pages" section and Save. They are kept in Strapi's plugin store. With none ticked the scheduled check doesn't run.
- **Schedule:** every 15 minutes the CMS looks whether the last check is older than `SITE_SPEED_INTERVAL_HOURS`; if so it checks the daily pages. With several CMS instances only one checks at a time (a Postgres advisory lock).
- **Run now** asks which pages to check this time (the daily pages are ticked to start with). It is refused when switched off, with no key, with no pages chosen, while a check runs, or within 2 minutes of the last one.
- Each page is checked on mobile, then desktop, one call at a time, 5 s apart, at most 120 s per call. A failed call is kept as a failed row and the check carries on.
- **Storage:** two plain Postgres tables the plugin creates on start, `site_speed_runs` (one row per page, device and run) and `site_speed_reports` (each run's full report, gzipped; the newest 60 per page and device are kept). Runs and reports older than 90 days are deleted after each check. They are not content types, so they don't show in the Content Manager.
- **Full report:** opens in a new tab in Lighthouse's own viewer (`server/lighthouse-report/standalone.js`, Lighthouse 13.5.0, Apache-2.0). The admin asks for a one-time link that works once, within 60 seconds; the report page has its own strict Content-Security-Policy (only its own scripts, by nonce).
- **Who can see it:** two permissions, "See site speed results" (`plugin::site-speed.read`) and "Run checks and choose the daily pages" (`plugin::site-speed.run`), under Settings > Roles > Plugins > Site speed. Super Admin has both by itself. No other role gets them automatically (Strapi's default roles are Super Admin, Editor and Author): tick them for the roles that should have them.

Settings (in `.env`, read on start):

- `SITE_SPEED_MODE`: `off` (default) or `on`.
- `PSI_API_KEY`: a Google PageSpeed Insights API key. Checks are off unless the mode is on and a key is set. The key is never logged, stored or shown.
- `SITE_SPEED_INTERVAL_HOURS`: how often the daily pages are checked (default 24).

Tests: `pnpm test` in this folder (`test/site-speed.test.js`, Node's own test runner). They never call Google. The database tests use the local Postgres (`docker compose up -d db`, port 55435, `DATABASE_PASSWORD` in the environment, for example `node --env-file=../../.env --test test/*.test.js`) in their own schema, and are skipped when it can't be reached.

## Redirects and Activity log

Two plugins from the company template (`headless-template-astro-strapi` 9668064), as they are there; each has its own README in `src/plugins/<name>/`.

- **Redirects** (Content Manager > Redirect): an old address (`from`, for example `/old-sale`), where it goes now (`to`), the status (301 permanent by default) and, for a pattern, `isRegex` (`/product/(.+)` to `/products/$1`). The website follows them on every page (`apps/web/src/lib/redirects.ts`, keeping the query string) and reports each use, so the list shows how often each redirect is still used (`hits`, written every 30 s). The website reads the list with its Read Only token (`/api/redirects/list`); a change shows at once, through the publish ping.
- **Activity log** (side menu): who created, changed, published or deleted what, and what changed (field names, never the values), including Media Library uploads. Filters by date, action, type and account; CSV export. Two permissions under Settings > Roles > Plugins (read; export, because a CSV leaves the CMS); Super Admin has both. Entries older than `ACTIVITY_LOG_RETENTION_DAYS` (default 90) are deleted.

## Site health

Site health (side menu, super admins; other roles can be given "See site health") checks the setup when opened:
database, settings, photo storage (saves and removes a small test file in the bucket), Strapi's own emails, the
website refresh (refused without the secret, accepted with it) and the website (`/readyz`). Each says OK, Check or
Problem, with what to do. Nothing is saved and no email is sent. From the company template's site-health plugin,
only the six checks that fit here (it also checks reCAPTCHA, preview, an image proxy, webhooks and Cloudflare, which
we don't have yet).

## Search preview

In the editor's side panel, pages and Product stories show how Google would list them (title, site name,
description), from the form as you type, with the title and description lengths. From the company template's seo
plugin; only this part, since the SEO fields and the home page's Organization block were already here.

## Testing a fresh start

`node --env-file=.env scripts/cms-two-starts.mjs` (from the repo root, under `vault run --` when `.env` holds vault
references) starts the CMS twice on a throw-away database: as a fresh deploy, then a restart. It checks anonymous
visitors are refused, the first admin from `BOOTSTRAP_ADMIN_*` signs in, HTML uploads are refused, and nothing is
created twice. A few minutes; needs the local Postgres.

## The publish ping

When content (or a redirect) is created, changed, deleted, published or unpublished, the CMS sends a POST to the website at `WEB_REFRESH_URL`, with the secret `CMS_REFRESH_SECRET` in the `x-cms-secret` header. The website clears its content cache, so the change shows at once. Several saves in a row (a publish touches both draft and published copies) become one ping, sent after 300 ms.

If `WEB_REFRESH_URL` or `CMS_REFRESH_SECRET` is missing, the CMS logs a warning. The website then shows changes only when its cache runs out (60 seconds by default).

## No calls home

Telemetry is off (`STRAPI_TELEMETRY_DISABLED=true` and `telemetryDisabled` in `package.json`). Update checks are off (`logger.updates.enabled=false` in `config/server.js`). The admin never opens a browser by itself.

## Environment variables

See `.env.example`. The main ones:

- Database: `DATABASE_URL` (used first when set, for example on Railway), or `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USERNAME`, `DATABASE_PASSWORD`.
- Secrets: `APP_KEYS` (four values, comma separated), `API_TOKEN_SALT`, `ADMIN_JWT_SECRET`, `TRANSFER_TOKEN_SALT`, `JWT_SECRET`, `ENCRYPTION_KEY`.
- `HOST`, `PORT` (default 1337), `PUBLIC_URL` (this CMS's public address). The CMS always trusts the proxy in front of it (Railway, later Cloudflare) for the visitor's address.
- `WEB_REFRESH_URL`, `CMS_REFRESH_SECRET`, `SEED_ON_BOOT`, `SEED_DATASET`.
- Bucket for uploads (all four, or none for local uploads): `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`; optional `S3_REGION` (default `auto`) and `S3_FORCE_PATH_STYLE=true` for MinIO-style stores. (They were `AWS_*` before 5 Nov.)
- `MAX_UPLOAD_MB`: largest upload (default 25).
- `CORS_ORIGINS`: browser sites allowed to call the API, comma separated. None by default: the website calls the CMS from its server.
- `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`: the first admin, made on start when there is none (a fresh deploy then has no open "register the first admin" page).
- `DATABASE_SSL`, `DATABASE_SSL_REJECT_UNAUTHORIZED`: encryption is on, and the certificate checked, for a database reached over a network; off for this PC and Railway's private network.

**Settings check:** the CMS refuses to start, naming each problem, when a secret or the database is missing, a group (bucket, refresh, first admin) is half set, an address isn't a web address, or, on Railway, the bucket or the refresh is missing.

**Uploads:** files over `MAX_UPLOAD_MB`, HTML, XHTML and XML are refused, and so is any file whose content is markup whatever its name (`src/middlewares/upload-content-check.js`), because a web page in the bucket could run code when opened. SVG drawings are allowed: on upload they are cleaned with DOMPurify's SVG rules (`dompurify` 3.4.17 on `jsdom` 30.1.3; no scripts, event handlers, embedded HTML, `style` or `javascript:` links) and stored cleaned; one with nothing safe left is refused.

**Routes:** the website only reads, so each content type's API answers `find` only; editors work in the admin. **Crashes:** an unhandled rejected promise is logged, and the CMS stays up. **Sidebar:** content types are numbered in their `schema.json` (`01. Product story`) to fix their order; the admin shows the names without the number.

On the host (outside Docker) use another port, for example `PORT=13370`, because Windows reserves 1337 on this PC. The local database is this repo's Postgres container on port 55435 (`DATABASE_PORT=55435` in `.env`); port 5432 may be another project's.

## How to add a new block type

1. Make the schema: a new JSON file in `src/components/blocks/`, for example `src/components/blocks/quote.json`. Copy `small-print.json` and change the fields.
2. Add it to the Page's block list: in `src/api/page/content-types/page/schema.json`, add `"blocks.quote"` to the `components` list of the `blocks` field.
3. Ask for it and draw it: add it to `POPULATE` and the `Block` type in `apps/web/src/lib/blocks.ts`, write a component in `apps/web/src/components/blocks/`, and add a `case 'blocks.quote':` to `apps/web/src/components/blocks/PageBlocks.astro`. A test checks that every block the Page holds is in the page query.

Blocks the site does not know are skipped, so step 3 is what makes the block appear. Restart the CMS after changing a schema.
