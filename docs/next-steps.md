# Next steps

Written 4 Nov 2026 when Damitha paused. Staging (Railway, project Comfort Outlet, environment Staging) runs main.

## 1. Bring over the rest of the company Strapi template (approved by Damitha)

Reference: `J:\0-Surge\headless-template-astro-strapi` (Strapi 5.52, TypeScript, template 0.4.0; read only). Port to our JavaScript Strapi.
Done already: the public role reads nothing; the website reads with the Read Only API token (`CMS_TOKEN`).

Fixes (do these first):
- [ ] Start-up settings check: refuse to start on Railway with a missing or half-set group (bucket, refresh URL and secret). (`apps/cms/src/env.ts` in the template)
- [ ] Rename the bucket settings `AWS_*` to `S3_*` (config, docs, the cms service's Railway variables).
- [ ] Uploads: refuse HTML, XHTML and XML; cap the size; clean SVGs (needs dompurify and jsdom: ask before installing).
- [ ] CORS: allow only listed origins (`CORS_ORIGINS`).
- [ ] `proxy: true` always; Postgres TLS on by default with keepalive.
- [ ] Log unhandled rejections so one bad request cannot crash the CMS.
- [ ] Every core router lists only the actions it needs (`only:`).
- [ ] No sample content on live: seed version marker, seeding opt-in under `NODE_ENV=production`.
- [ ] First admin created from settings on a fresh deploy (`BOOTSTRAP_ADMIN_*`).
- [ ] Cold-start and second-boot test (anonymous refused, token works, nothing created twice).
- [ ] Sidebar order by number prefix (editor experience).
- [ ] `/api/shop-products` is open to anyone: limit it to signed-in admins.

Plugins (from the template's `apps/cms/src/plugins/`):
- [ ] redirects: editor-managed redirects with hit counts; the shop must follow them.
- [ ] activity-log: who changed what, CSV export.
- [ ] seo: check first what it adds beyond our page and Product story SEO fields; skip any overlap.
- [ ] site-health: check first against our Site speed plugin; bring only what it doesn't cover.

Not to copy: streaming uploads through Strapi (we use signed bucket links), the webhook store (we have the publish ping), the bucket required locally, forms, the page-builder sections and the template-diff tools.

## 2. Waiting on Damitha's checks on staging

- [ ] Site speed page after a run: scores, vitals, To improve, trend, Report link, daily pages saved.
- [ ] Sign in and forgot password (Comfort Outlet branding), product picker, a photo upload reaching the bucket.

## 3. Waiting on others

- [ ] ERP product photos: built on the connector's local branch (8e33b73), waiting for the ERP team (change C). Then golden-template maps them in the adapter, and the Strapi gallery switches from photo address to the photo's permanent key.
- [ ] golden-template to bring in: BrowseQuery.inStock, listings without reloads, search keeping the listing on empty filters.

## 4. Before going live

- [ ] Resend API key (`SMTP_PASS`) for emails.
- [ ] Staging ERP with PAYable instead of the demo (mock) adapter.
- [ ] Comfort Outlet's own pages and wording into Strapi (the CMS still holds the template's sample content).
- [ ] Cloudflare in front; `TRUSTED_PROXY_HOPS=2` then.
- [ ] Live sign-off by Damitha.
