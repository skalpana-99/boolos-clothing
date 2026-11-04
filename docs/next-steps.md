# Next steps

1. [x] Start fresh repo from Comfort Outlet commit `a1ed1d2`.
2. [x] Update Strapi (`apps/cms`) from `surge-cloud-headless-core` (`golden-template`).
3. [x] Configure `site.config.json` with store id `boolos`, prefix `BLS-`, brand kit `boolos`.
4. [x] Create `packages/ui/brands/boolos/tokens.css` with Boolos design tokens.
5. [x] Create build plan `plan/Boolos - Build Plan - 2026-11-04.md`.
6. [x] Port 13 Boolos products from prototype to `sample-data/catalogue.json` and copy product photos to `apps/web/public/img/`.
7. [x] Adapt Astro storefront pages in `apps/web` to match Boolos layout and navigation 1:1 with dev tags.
8. [x] Generate local secrets via `scripts/make-env.mjs` and verify with `pnpm test` (100% pass across all 5 packages) and `npx astro check` (0 errors across 127 files).
9. [x] Run `scripts/qa-dev-tags.mjs` to generate `docs/dev-tags.md` (all 26 pages pass, 782 tags mapped).
10. [x] Run `node scripts/smoke-checkout.mjs` (14/14 steps pass, order `BLS-10001` confirmed).
11. [x] Run `node scripts/qa.mjs` comprehensive QA suite (health, headers, 11 key pages, 32-page crawler, SEO, checkout, phone/desktop browser checks all pass).
12. [ ] Launch local Postgres via Docker Desktop (`compose.yaml`).
13. [ ] Start Strapi 5 (`apps/cms`) and create first admin user.
14. [ ] Seed Strapi content (navigation, order copy, product stories for Drop 01) and connect `CMS_TOKEN`.
15. [ ] Coordinate with DC and ERP team for live ERPNext connector keys and PAYable sandbox credentials.
