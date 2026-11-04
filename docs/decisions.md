# Decisions

| Date | Decision | Why | Affects |
|---|---|---|---|
| 2026-11-04 | Start Boolos Store repository from Comfort Outlet commit `a1ed1d2`, using `golden-template` branch for the latest Strapi 5 CMS foundation. | Follows `NEW-STORE-GUIDE.md` workflow for new headless stores. | Base architecture, all apps and packages |
| 2026-11-04 | Store identity: id `boolos`, display name `Boolos`, order prefix `BLS-`, brand kit `boolos`, devTagPrefix `""` (format `boolos:<component>:<page>`). | Standard site config and dev tag convention per NEW-STORE-GUIDE.md. | Config, dev tags, orders |
| 2026-11-04 | Build 1:1 with approved Boolos prototype: purple palette (`#55066b`, `#3d044d`, `#f2e6f5`), Manrope body, Oswald display, 3:4 portrait product images. | Approved UI/UX prototype specification. | Brand kit (`packages/ui/brands/boolos/tokens.css`), UI components |
| 2026-11-04 | Delivery only for now; island-wide delivery with free shipping over Rs 10,000; flat fee Rs 450 (Rs 350 Colombo). | Client specification in prototype. | Checkout, delivery rules, shipping policy |
| 2026-11-04 | Initial target environment: `demo` with offline mock commerce adapter (`sample-data/catalogue.json`). | Allows complete local development of storefront and CMS without live ERP dependencies. | Ports, Astro web app, local dev |
| 2026-11-04 | Dev tags (`data-sc-id="boolos:<component>:<page>"`) mandatory on every section and control from day one. | Required for Surge Cloud debugging tools and company platform integration. | All Astro pages and UI components |
| 2026-11-04 | Ports tests isolated with dedicated fixtures (`multibuy-catalogue.json`). | Prevents store-specific catalogue changes from breaking reusable ports contract test suite. | `packages/ports/test` |
| 2026-11-04 | Add macOS Playwright cache path (`~/Library/Caches/ms-playwright`) to browser locator. | Enables automated browser QA tests to discover installed headless Chromium on macOS. | `scripts/qa-browser.mjs` |
