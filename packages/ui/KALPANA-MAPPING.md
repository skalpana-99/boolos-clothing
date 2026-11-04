# The SC-component library → @surge/ui

Source: github `skalpana-99/SC-component`, commit `ed69d92` (Astro 7.4.4), read from `reference/sc-component-kalpana/`
(never edited). DC plans to push the cleaned components back later, so every change is listed here.

## What changes for every component

- **Tokens, not fixed values.** Colours, sizes and fonts become `--sc-color-*`, `--sc-space-*` and `--sc-font-*` from the
  brand kit (`brands/plain/tokens.css`). Tokens added for these components: `--sc-font-size-xs` (13px),
  `--sc-font-size-sm` (14px), `--sc-font-size-lg` (18px), `--sc-line-height-relaxed`, `--sc-space-5` (20px).
  Pixel sizes round to the nearest space token, so some gaps move by 2 to 4px. Also added while porting:
  `--sc-color-border-strong`, `--sc-color-hover`, `--sc-color-pressed`, `--sc-color-disabled`, `--sc-color-backdrop`,
  `--sc-font-size-xl`, `--sc-control-size` (46px controls) and `--sc-product-image-ratio`. Kept fixed on purpose
  (structure, as in `base.css`): 1px borders, 2px focus outlines and their offsets, 44px minimum touch targets, the
  accordion's 14px plus/minus icon, and layout breakpoints (CSS cannot use tokens in media or container queries).
  Its dark `#202020` buttons become the brand accent colour.
- **Dev tags.** A `devTag` prop (the site's tagger). The outer element gets `devTag('<component>')` and key parts
  get `devTag('<component>__<part>')`. The site adds its prefix from `look.devTagPrefix` in `site.config.json`
  (`co-` gives `co-product-card`). Without dev tags nothing is printed.
- **Imports end in `.ts`**, so Node runs the unit tests directly (no `tsx`).
- **Layout:** components in `components/commerce/` or `components/content/`; types, service and browser files in
  `features/<feature>/`, keeping the original split. Its per-feature `api.ts` (fetching `COMMERCE_API_BASE_URL`) is
  replaced by our ports layer where it fits (see each component).
- **Tests:** her unit tests are in `test/` with only the import paths changed. Her browser checks become checks on
  the template site's `/library` page and the site's QA.

## Per component

| Original | Ours | What changed |
|---|---|---|
| `src/features/breadcrumbs/Breadcrumbs.astro` | `components/content/Breadcrumbs.astro` | Tokens; dev tags on the nav, each link and the current page; one gap size on all widths. |
| `src/features/breadcrumbs/breadcrumbs.types.ts` | `features/breadcrumbs/breadcrumbs.types.ts` | `devTag` prop added. |
| `src/features/breadcrumbs/breadcrumbs.service.ts` | `features/breadcrumbs/breadcrumbs.service.ts` | Unchanged (import path only). |
| `tests/breadcrumbs.test.ts` | `test/breadcrumbs.test.ts` | Import paths only. |
| `src/features/accordion/Accordion.astro` | `components/content/Accordion.astro` | Tokens; dev tags on the accordion and each item; one padding size on all widths. |
| `src/features/accordion/accordion.types.ts` | `features/accordion/accordion.types.ts` | `devTag` prop added. |
| `src/features/accordion/accordion.service.ts`, `accordion.demo.json` | `features/accordion/` | Unchanged (import path only). |
| `tests/accordion.test.ts` | `test/accordion.test.ts` | Import paths only. |
| `tests/accordion.browser.mjs` | `scripts/qa-library.mjs` (accordion checks) | Same checks on our `/library` page: mouse, keyboard, focus, no JavaScript, Unicode, markup as text, long words, empty state. Her CMS-error page (503) is not ported: our Faq is a CMS block (below). |
| (ours) `components/Faq.astro` | `components/Faq.astro` | Now draws the Accordion. Props unchanged. If content fails the accordion's checks the block draws nothing and logs the reason, so one bad FAQ cannot break a page. |
| `tests/breadcrumbs.browser.mjs` | `scripts/qa-library.mjs` (breadcrumbs checks) | Links, current page, separators hidden from screen readers, long labels on a 320px phone. |
| `src/features/quantity-stepper/QuantityStepper.astro` | `components/commerce/QuantityStepper.astro` | Tokens (new: `--sc-control-size` for the 46px buttons, `--sc-color-border-strong`, `-hover`, `-pressed`, `-disabled`, `--sc-font-size-xl`); dev tags on the stepper, `__decrease`, `__value`, `__increase`. Output text 15px → base size (16px). |
| `src/features/quantity-stepper/quantity-stepper.types.ts` | `features/quantity-stepper/quantity-stepper.types.ts` | `devTag` prop added. |
| `src/features/quantity-stepper/quantity-stepper.service.ts`, `.browser.ts` | `features/quantity-stepper/` | Unchanged (import paths only). |
| `tests/quantity-stepper.test.ts` | `test/quantity-stepper.test.ts` | Import paths only. |
| `tests/quantity-stepper.browser.mjs` | `scripts/qa-library.mjs` (stepper checks) | Limits under rapid clicks, one event per change, keyboard, zero minimum, independent instances, fixed/disabled, form fields and reset, 44px buttons, no JavaScript. |
| `src/features/products/ProductCard.astro` + our `components/ProductCard.astro` | `components/commerce/ProductCard.astro` | **Merged.** Her structure: photo or "Photography coming soon" placeholder, stock label over the photo, screen-reader price labels, `headingLevel` (default now `h3`), no browser JS. Ours kept: link to `/products/<handle>`, summary line, labels for low ("Only a few left"), out ("Sold out") and pre-order (hers labels only low, as "Low stock"). Photo shape is the token `--sc-product-image-ratio` (plain kit 1/1; hers was 3/4). Dev tags: card, `__image`, `__stock`, `__title`, `__price`. Our old `components/ProductCard.astro` is removed; `ProductGrid` prepares all cards once and draws this one. |
| `src/features/products/products.types.ts` | `features/products/products.types.ts` | Input is `ProductCardSource` (the shape of the ports layer's `Product`) instead of her `CatalogProduct`. Card data adds `href`, `summary`, `stockBand`. |
| `src/features/products/products.service.ts` | `features/products/products.service.ts` | `toProductCard(product, format)`: money uses the site's format function (site config), not Intl with a currency. Same rules: invalid price throws (never shown as 0), comparison only when valid and higher. `prepareProductCards` for lists. |
| `src/features/products/products.api.ts`, `catalog.demo.json` | (not ported) | Fetching and validating `/catalog` is the ports adapters' job (mock and connector), which already return checked products. Demo data comes from the mock adapter. |
| `src/features/products/products.media.ts` | (not ported) | Photos come from the ports product (and the CMS gallery on product pages). |
| `tests/products.test.ts` | `test/products.test.ts` | Adapted to the ports-shaped input: price mapping, comparison rules, invalid prices rejected, stock labels, missing media and long titles, one preparation per list. Her `/catalog` parsing, demo/live mode and network-failure tests are covered by the ports adapters' own tests. |
| `tests/browser.mjs` (product cards) | `scripts/qa-library.mjs` (product card checks) | Photo size and alt, link, price labels, placeholder, sold-out and pre-order labels, no old price, no link, long titles on a 320px phone, no browser JS. |
| `src/features/related-products/RelatedProducts.astro` | `components/commerce/RelatedProducts.astro` | Uses the merged ProductCard. Tokens; heading uses the site's h2 size; dev tag on the section (cards keep their own). Breakpoints in rem (48rem, 30rem). |
| `src/features/related-products/related-products.types.ts` | `features/related-products/related-products.types.ts` | `devTag` prop added. |
| `src/features/related-products/related-products.service.ts`, `.demo.json` | `features/related-products/` | Unchanged (import paths only). |
| `tests/related-products.test.ts` | `test/related-products.test.ts` | First three unchanged; the catalogue test now uses cards prepared from ports products. |
| `tests/related-products.browser.mjs` | `scripts/qa-library.mjs` (related checks) | Order, no current product or repeats, empty state, 3/2/1 columns, no sideways scroll. |
| `src/features/add-to-cart/AddToCartButton.astro` | `components/commerce/AddToCartButton.astro` | No `mode`/`demoOutcome` props (the site's ports adapter decides: mock in demo); new `endpoint` prop (default `/api/cart/lines`). Button uses the brand accent colour and `--sc-control-size`; dev tags on the wrapper, `__button`, `__status`. |
| `src/features/add-to-cart/add-to-cart.types.ts` | `features/add-to-cart/add-to-cart.types.ts` | Line keyed by `handle` (ports `addToCart` takes a handle), not `storefront_uid`. Replies add `item_count`. New `AddToCartPorts` (what the route needs from ports) and `CartAddedDetail`. |
| `src/features/add-to-cart/add-to-cart.api.ts` | `features/add-to-cart/add-to-cart.api.ts` | Same flow (same-origin only, one request at a time, lost response = uncertain, never retried). Ids are opaque strings, not UUIDs. Endpoint passed in instead of demo/live. |
| `src/features/add-to-cart/add-to-cart.service.ts` | `features/add-to-cart/add-to-cart.service.ts` | `handle` instead of `storefront_uid`; quantity capped at 99 (ports limit); messages added for ports reasons (`not_found`, `not_purchasable`, `out_of_stock`, `cart_full`); its demo `cartExamples` dropped. |
| `src/features/add-to-cart/add-to-cart.browser.ts` | `features/add-to-cart/add-to-cart.browser.ts` | Posts to the given endpoint; `cartadded` detail is `{ line, itemCount }`. |
| `src/features/add-to-cart/add-to-cart.server.api.ts`, `src/pages/api/cart/lines.ts`, `demo-lines.ts` | `features/add-to-cart/add-to-cart.server.ts` + site route `apps/web/src/pages/api/cart/lines.ts` | Her proxy to Dose's commerce API (session creation, `dose_cart` credential) is replaced by `addLineRoute(request, ports, ctx)`: same-origin check, one validated line, variants refused (our ports have none yet), add via ports, confirm by finding the product's line. Ports refusals are definite errors; anything else is "unconfirmed" (uncertain). No demo route: demo is the mock adapter. |
| `tests/add-to-cart.test.ts` | `test/add-to-cart.test.ts` | Same validation, reply-parsing, same-origin, never-retry and one-at-a-time tests (keyed by handle); her Dose proxy tests replaced by route tests over a fake ports layer. |
| `tests/add-to-cart.browser.mjs` | `scripts/qa-library.mjs` (add-to-cart checks) | Real add through the mock adapter (shows in `/cart`), `cartadded` event, refusals, option required before sending, variant refused, switched off, no JavaScript. |
| `src/features/cart-item/CartItem.astro` | `components/commerce/CartItem.astro` | No `removalMode`/`demoOutcome` props; new `endpoint` (default `/api/cart/remove`). Photo shape uses `--sc-product-image-ratio`. Tokens; widths in rem (7rem/5rem image, 48rem and 33.75rem breakpoints). Dev tags on the line, `__title`, `__quantity`, `__price`, `__remove`. |
| `src/features/cart-item/cart-item.types.ts` | `features/cart-item/cart-item.types.ts` | Input is `CartItemSource` (the shape of a ports `CartLine`: `lineId`, `title`, `qty`, `unitMinor`, `image`, optional `options`) instead of her `CartItemInput` with currency. Removal reply and event may carry `itemCount`. New `CartItemPorts`. |
| `src/features/cart-item/cart-item.service.ts` | `features/cart-item/cart-item.service.ts` | `toCartItem(line, format)`: site money format, photo from the line (her media map dropped), same rejection of bad prices and quantities. `removeCartItem` unchanged apart from passing `itemCount` through. |
| `src/features/cart-item/cart-item.api.ts` | `features/cart-item/cart-item.api.ts` | Her demo fixture loader and simulated removal are replaced by `requestRemoveCartItem` (same-origin POST). |
| `src/features/cart-item/cart-item.browser.ts` | `features/cart-item/cart-item.browser.ts` | No demo mode: removes through the element's endpoint unless a handler is passed (the drawer). Same states, focus move and `cartitemremoved` event. |
| `src/features/cart-item/cart-item.media.ts`, `.demo.json` | (not ported) | Photos and lines come from the ports layer. |
| (new) | `features/cart-item/cart-item.server.ts` + site route `apps/web/src/pages/api/cart/remove.ts` | `removeLineRoute(request, ports, ctx)`: same-origin, validated id, remove via ports; a line already gone counts as removed; a closed basket is a refusal; anything else is uncertain. |
| `tests/cart-item.test.ts` | `test/cart-item.test.ts` | Mapping, price/quantity rejection, identity, and her removal tests unchanged; route tests over a fake ports layer added. |
| `tests/cart-item.browser.mjs` | `scripts/qa-library.mjs` (cart item checks) | Real removal through the mock adapter (gone after reload, focus moves), options, placeholder, removal off, unconfirmed removal never claimed, phone layout. |
| `src/features/cart-drawer/CartDrawer.astro` | `components/commerce/CartDrawer.astro` | No `mode` prop; new `viewEndpoint`, `removeEndpoint`, `floatingButton`. Floating button and checkout use the brand accent; the drawer uses the page background; tokens; width 33.75rem; z-index added to the floating button. The initial count is shown. Dev tags on the drawer, `__open`, `__close`. |
| `src/features/cart-drawer/CartDrawerPanel.astro` | `components/commerce/CartDrawerPanel.astro` | Shows **Subtotal** (the ports cart's server-side subtotal) and "Delivery is worked out at checkout", instead of net/tax/total from a Dose quote (our sites show no tax lines). Checkout link is greyed while `inert`. Dev tags `cart-drawer__total`, `__checkout`. |
| `src/features/cart-drawer/cart-drawer.types.ts` | `features/cart-drawer/cart-drawer.types.ts` | Input is `CartDrawerSource` (the shape of a ports `Cart`); totals are `{ subtotal }`. Her request/quote/catalogue types are dropped. |
| `src/features/cart-drawer/cart-drawer.service.ts` | `features/cart-drawer/cart-drawer.service.ts` | `checkoutLink` unchanged. `prepareDrawer(cart, format, checkoutHref)` from the ports cart; her `demoSnapshot` and `snapshotFromQuote` are dropped. |
| `src/features/cart-drawer/cart-drawer.api.ts` | `features/cart-drawer/cart-drawer.api.ts` | Endpoint passed in; no request state sent (the server renders the current cart). |
| `src/features/cart-drawer/cart-drawer.browser.ts` | `features/cart-drawer/cart-drawer.browser.ts` | Same dialog behaviour (focus trap, Escape, outside click, refresh queue, checkout inert until confirmed). Removal through the site route (no demo); any successful add opens or refreshes it; basket counts page-wide (`[data-basket-count]`) are updated; checkout is also made inert when a refresh fails. Her demo scenario selector is dropped. |
| `src/features/cart-drawer/cart-drawer.server.api.ts`, `src/pages/api/cart/drawer-view.astro` | site route `apps/web/src/pages/api/cart/drawer-view.astro` | Renders `CartDrawerPanel` for `shop().getCart(shopper)`; same-origin POST only; no-store. Her Dose quote/catalogue reads and credential handling are the ports adapters' job. |
| `tests/cart-drawer.test.ts` | `test/cart-drawer.test.ts` | `checkoutLink` test unchanged; its demo and quote tests become tests of `prepareDrawer` (server subtotal shown as given, empty basket has no checkout, invalid values fail). |
| `tests/cart-drawer.browser.mjs` | `scripts/qa-library.mjs` (drawer checks) | Modal open, focus to Close, Escape returns focus, Tab trapped, outside click, second trigger, add opens it with the line, count and subtotal, removal inside, empty state, phone width, no JavaScript. |
| `src/features/order-note/OrderNoteField.astro` | `components/commerce/OrderNote.astro` | Renamed to OrderNote. No `mode` prop; new `endpoint` (default `/api/cart/order-note`). Save button uses the brand accent; tokens; max width 37.5rem. Dev tags on the form, `__text`, `__save`. |
| `src/features/order-note/order-note.types.ts` | `features/order-note/order-note.types.ts` | No demo outcome type. New `OrderNotePorts` with optional `getOrderNote`/`setOrderNote` (our ports contract has no order note yet). |
| `src/features/order-note/order-note.service.ts` | `features/order-note/order-note.service.ts` | Rules unchanged (500 characters, normalisation, refusing "coupon"). `saveOrderNote` takes the endpoint instead of mode/outcome; new message for shops without order notes (`note_not_supported`). |
| `src/features/order-note/order-note.api.ts`, `.browser.ts` | `features/order-note/` | Endpoint passed in (no demo route); otherwise unchanged. |
| `src/features/order-note/order-note.server.api.ts`, `src/pages/api/cart/order-note.ts`, `demo-order-note.ts` | `features/order-note/order-note.server.ts` + site route `apps/web/src/pages/api/cart/order-note.ts` | `loadOrderNote(ports, ctx)` and `saveNoteRoute(request, ports, ctx)` over the ports layer. Without note support: the field is off and saving answers 501 `note_not_supported`, never a fake save. The site's route passes no note ports until order notes are decided. `/library` uses a preview store in server memory (`apps/web/src/lib/library-preview.ts`, route `/api/library/order-note`, 404 on live). |
| `tests/order-note.test.ts` | `test/order-note.test.ts` | Her normalisation, limit, loading, saving and transport tests (no demo/live arguments); her Dose API tests become route tests over a fake ports layer, plus a ports layer without notes. |
| `tests/order-note.browser.mjs` | `scripts/qa-library.mjs` (order-note checks) | Field off without note support (and the route answers 501), counter, save only real changes, confirmation, kept after reload, clearing, too long and "coupon" refused before any request, text never shortened. |

## After the port (2 Nov, DC)

- **Error colour.** New token `--sc-color-error`. Shared components use it for errors, "couldn't confirm" states, invalid
  fields and the "Sold out" label (before: `--sc-color-sale`), so a brand can make sale any colour (Comfort Outlet: steel)
  and keep errors red. `base.css` `.sc-notice--error` uses it too.
- **Numbered dev tags for lists.** `features/dev-tags/dev-tags.ts` `indexedTag(devTag, n)`: `product-card` becomes
  `product-card-3`, `product-card__price` becomes `product-card-3__price`. Used by ProductGrid, RelatedProducts and the
  drawer's lines (`cart-item-1__remove`). The original components had no tags.
