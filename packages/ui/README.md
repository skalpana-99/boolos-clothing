# packages/ui

Reusable shop components for Astro (written as `.astro` files). Every site made from this repo uses them.

## Structure and skin

Two ideas keep sites easy to restyle:

- **Structure** is the shared code: the components in `components/` and the layout CSS in `styles/base.css`.
- **Skin** is the look: a **brand kit** in `brands/<kit>/tokens.css`.

A **token** is a named style value, like `--sc-color-accent` or `--sc-space-4`. These are CSS variables. Components and `base.css` use only tokens. They never hard-code a colour, font or size. So changing the tokens changes the whole look, and no component needs editing.

A site picks its kit with `look.brandKit` in `site.config.json`. The default kit is `plain`, a neutral look. The shop layout (`apps/web/src/layouts/Shop.astro`) finds the folder `brands/<brandKit>/` and loads its `tokens.css`.

Token groups in `plain/tokens.css`: fonts and sizes (`--sc-font-*`, `--sc-line-height*`), colours (`--sc-color-*`),
radius, spacing (`--sc-space-*`), control size, product photo shape (`--sc-product-image-ratio`), max width, shadow.

## Components (`components/`)

| Component | What it draws |
|---|---|
| `Header` | Logo or name, main links, account link and basket count. |
| `Footer` | Link columns, contact line, small print. |
| `AnnouncementBar` | A thin message bar above the header. Draws nothing without a message. |
| `Hero` | Heading, text, optional button and image. |
| `RichText` | A heading and paragraphs. Plain text only, no raw HTML is injected. |
| `ProductGrid` | A titled grid of product cards (`commerce/ProductCard`), prepared once for the list. |
| `Price` | A price, with the old price struck through when it was higher. |
| `CtaBand` | A full-width band with a line of text and a button. |
| `Faq` | The CMS FAQ block: draws `content/Accordion`. |
| `Blocks` | Draws a CMS page's blocks in order. Skips blocks it does not know. |

Components take their data as props. Prices arrive as minor units and a `format` function, so a component never knows the currency.

### Storefront components (from the SC-component library)

| Component | What it does |
|---|---|
| `commerce/ProductCard` | One product: photo or placeholder, stock label, title, summary, price, old price. No browser JS. |
| `commerce/RelatedProducts` | A row of product cards for IDs the page supplies, in order. |
| `commerce/QuantityStepper` | − / number / + within limits; fires `quantitychange`. |
| `commerce/AddToCartButton` | Adds the form's selection through the site's `/api/cart/lines`; fires `cartadded`. |
| `commerce/CartItem` | One basket line with Remove (through `/api/cart/remove`); fires `cartitemremoved`. |
| `commerce/CartDrawer` (+ `CartDrawerPanel`) | Basket drawer (`<dialog>`) from the server's cart (`/api/cart/drawer-view`). |
| `commerce/OrderNote` | A note on the basket. Off until the ports layer has order notes. |
| `content/Breadcrumbs` | Breadcrumb trail; the current page is not a link. |
| `content/Accordion` | Questions and answers on native `<details>`. |

Each one has a feature folder, `features/<feature>/`, with the original split: `*.types.ts` (types and props),
`*.service.ts` (rules, preparing data), `*.api.ts` (browser-safe same-origin requests), `*.browser.ts` (small client
script) and, for the cart, `*.server.ts` (what the site's route calls with its ports and the shopper's session). The
site's routes are in `apps/web/src/pages/api/cart/`. Pages prepare data with the service (for example
`toProductCard(product, money)`) and pass it in; components never call the ERP or know a currency.

**Dev tags:** every component takes `devTag` (the site's tagger, `tagger(cookies, page)` in `apps/web/src/lib/dev-tags.ts`)
and tags its outer element `<component>` and key parts `<component>__<part>`. The site adds `look.devTagPrefix` from
`site.config.json` (e.g. `co-`). Nothing is printed unless the browser opened a signed dev link.

**See and check them:** the template site's `/library` page (dev only, 404 on live) shows each component with edge cases.
`node scripts/qa-library.mjs <site url>` runs their behaviour checks there, and `scripts/qa.mjs` runs them as its
`library` step. Unit tests: `pnpm --filter @surge/ui test`. Every change from the originals is in
`KALPANA-MAPPING.md`.

## Add a brand kit

1. Copy `brands/plain/` to `brands/<new-name>/`. Use lower-case letters, digits and dashes.
2. Change the values in `tokens.css`. Keep every token name.
3. Set `look.brandKit` to `<new-name>` in `site.config.json`.
4. Run `pnpm site:validate`.

## Add a new CMS block

See the last section of `apps/cms/README.md`. In short: write the component here, then add a `case` for it in `components/Blocks.astro`.

## Rule: share it here

If a component is used by two sites, it moves into this package. Do not copy components between sites.

Use the components from a page like this:

```
import Hero from '@surge/ui/components/Hero.astro';
import '@surge/ui/styles/base.css';
```
