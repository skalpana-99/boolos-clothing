# apps/web: the shop website

This is the shop that shoppers see. It is built with **Astro**, a tool for making web pages. Here it runs as a Node server (`output: 'server'`), so pages are built when someone asks for them. That is needed for the basket, checkout and account pages.

It gets its content from two places:

- **Words, menus and page layout** come from Strapi (the CMS). See `apps/cms/README.md`.
- **Products, baskets, prices and orders** come from `@surge/ports`. See `packages/ports/README.md`.

Commands (run in this folder): `pnpm dev`, `pnpm build`, `pnpm start` (runs `dist/server/entry.mjs`), `pnpm check`.

## Pages

| Address | What it does |
|---|---|
| `/` | Home page. Shows the CMS page with slug `home`. If the CMS has no such page, shows a plain hero and the first 8 products. |
| `/collections` | All collections and all products. |
| `/collections/[handle]` | One collection and its products. Unknown handle gives a 404. |
| `/products/[handle]` | One product: photos, price, stock band, add-to-basket form. Extra text and photos come from the CMS "Product content", matched by the product's uid. |
| `/cart` | The basket. Change quantity or remove lines. |
| `/checkout` | Step 1. Contact details and a delivery or pickup choice. |
| `/checkout/review` | Step 2. Holds the stock, prices the order, shows the Pay button. |
| `/checkout/pay` | Starts the payment (POST only). Loads the gateway script, or redirects. |
| `/checkout/return` | Where the shopper lands after paying. Asks the ports for the real order state and refreshes every 2 seconds, up to 30 times. |
| `/orders/[id]` | An order page. Opens with the secret link (`?t=...`) or from the same browser session. |
| `/account` | Sign in with a 6-digit emailed code. Hidden (404) when `commerce.signIn` is `none`. |
| `/policies/[slug]` | Delivery, returns, privacy and similar pages, from the CMS. |
| `/mock-gateway/sdk.js` | The fake payment script. Only exists in mock mode. |
| `/mock-gateway/pay` | The fake hosted pay page with Pay and Decline buttons. Only in mock mode. |
| `/api/cart` | POST only. Basket changes from plain HTML forms (add, update, remove). |
| `/api/cms/refresh` | POST only. The CMS calls it after a publish to clear the content cache. Needs the shared secret. |
| `/livez` | "Is the process up?" Answers `ok`. Docker uses it as a health check. |
| `/readyz` | "Can it serve shoppers?" Returns JSON with the adapter name and checks for the settings file, the ports and the CMS. A CMS that is down does not make it fail. |
| 404 page | Shown for anything else. |

In mock mode every page shows a banner: "Demo shop: products and payments are pretend."

Pages are marked `noindex` (search engines are told to skip them) in every environment except `live`.

## Environment variables

All are read in `src/lib/env.ts`. A missing required one stops the site with a clear message. Copy values from `.env.example`.

| Variable | Needed? | What it is |
|---|---|---|
| `APP_ENV` | default `local` | `local`, `demo`, `staging` or `live`. The mock adapter refuses `live`. |
| `PORTS_ADAPTER` | default `mock` | `mock` or `connector`. |
| `SESSION_SECRET` | yes | Secret that signs the shopper's session cookie. |
| `PORTS_SECRET` | yes | Secret for order links and sign-in codes. At least 32 characters. |
| `CMS_URL` | default `http://127.0.0.1:4337` | Where the server reads Strapi. In Docker: `http://cms:1337`. |
| `CMS_PUBLIC_URL` | optional | Where browsers load CMS images from. Falls back to `CMS_URL`. |
| `CMS_TOKEN` | optional | A read-only Strapi API token. Content is public to read, so it can stay empty. |
| `CMS_CACHE_SECONDS` | default `60` | How long content is kept before asking Strapi again. |
| `CMS_REFRESH_SECRET` | yes | Secret shared with the CMS for the refresh ping. |
| `SITE_ORIGIN` | default `http://127.0.0.1:4321` | The site's public address. |
| `SITE_CONFIG` | default `../../site.config.json` | Path to the settings file, from the folder the server starts in. |
| `HOST`, `PORT` | optional | Where the server listens (defaults `127.0.0.1` and `4321`). |

## How content is read from Strapi

`src/lib/cms.ts` asks Strapi over HTTP when a page needs content. It keeps each answer in memory for `CMS_CACHE_SECONDS` (60 by default). So most page views do not hit Strapi.

When an editor saves or publishes, Strapi calls `/api/cms/refresh` with the shared secret in the `x-cms-secret` header. The website then clears the whole cache, and the change shows on the next view.

If Strapi is down, the site serves the last good copy. If it never had one, the page falls back to a simple version (for example the plain home page).

## Sessions

A shopper gets a random id in a cookie named `sc_session`. The cookie is signed (so it cannot be forged), `HttpOnly` (JavaScript cannot read it) and lasts 30 days. The cookie holds only the id. The basket, contact details and sign-in state live in the ports' store. The `Secure` flag is on when `SITE_ORIGIN` starts with `https://`.

## How errors are shown

The ports throw errors with a short **reason code**, like `out_of_stock`. A page that fails redirects back with `?error=out_of_stock`. The page looks the code up in `src/lib/messages.ts` and shows a friendly sentence. Only the code travels in the address, never free text. So nobody can put their own words on our pages with a crafted link. An unknown code shows "Something went wrong."

## Why SITE_ORIGIN is fixed when you build

`astro.config.mjs` reads `SITE_ORIGIN` at build time. It uses it for two safety settings:

- `checkOrigin`: the server refuses form posts that come from other sites (CSRF protection).
- `allowedDomains`: the server only trusts the `Host` and `X-Forwarded-*` headers for this one address.

So the address is baked into the build. If the public address changes, rebuild. In Docker it is passed as a build argument (`SITE_ORIGIN`) and as a runtime variable.
