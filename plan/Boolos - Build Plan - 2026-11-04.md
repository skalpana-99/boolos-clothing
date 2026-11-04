# Boolos Store - Build Plan (2026-11-04)

**Prepared for:** Damitha / Surge Cloud Core Team  
**Author:** Kalpana Bandara  
**Based on:** Comfort Outlet (`a1ed1d2`) + `surge-cloud-headless-core` (`golden-template`)

---

## 1. Overview & Architecture

Boolos is an online clothing and active lifestyle brand based in Sri Lanka.
The project follows the Surge Cloud headless architecture:

| System | Role |
|---|---|
| **Astro (`apps/web`)** | Server-rendered storefront for shoppers (fast, accessible, dev-tagged). |
| **Strapi 5 (`apps/cms`)** | Marketing content, hero banners, menus, policy pages, product stories. |
| **Ports (`packages/ports`)** | Commerce contract layer talking to the ERP (runs mock adapter locally). |
| **ERPNext / Surge Cloud** | Master catalog, stock levels, orders, pricing, customer records. |
| **PAYable** | Card payment processing. |

---

## 2. Pages & Routes

All routes follow the clean Shopify-style conventions used across Surge Cloud stores:

| Page | Route | Source of Data |
|---|---|---|
| **Home** | `/` | Hero slideshow & announcement from Strapi; featured collection rail from Ports (`browse`). |
| **Collections / Shop** | `/collections`, `/collections/[handle]` | Products & live stock bands from Ports; category story from Strapi. |
| **Product Detail** | `/products/[handle]` | Core pricing, variants, and stock from Ports; product story & gallery from Strapi. |
| **Search** | `/search` | Server-rendered search results via Ports (`browse`). |
| **Cart** | `/cart` + Drawer | Local cart state synced with Ports quote. |
| **Checkout** | `/checkout` | One-step checkout via Ports; Sri Lankan district delivery options. |
| **Order Confirmation** | `/orders/[id]` | Status and progress tracking via Ports; wording from Strapi (`order-copy`). |
| **Account** | `/account`, `/account/setup` | User login, profile, addresses, order history via Ports auth. |
| **Policies / Info** | `/policies/[handle]` | Markdown/Rich text policy content from Strapi (Delivery, Returns, Privacy, Terms, FAQ). |

---

## 3. Data Split: ERP vs Strapi

### What comes from the ERP (via `packages/ports`):
- Product Title, SKU, Storefront UID, Handle.
- Base Price, Compare-at Price (LKR minor units / cents).
- Color & Size variants with real-time stock levels (rendered to shoppers as stock bands: `In stock`, `Low stock`, `Sold out`).
- Order placement, tax calculation, discount code verification, and shipping fees (Free delivery at Rs 10,000; Rs 450 flat fee).

### What lives in Strapi (`apps/cms`):
- **Hero Carousel Slides:** Wide/tall banners, headlines, eyebrow tags, CTA links.
- **Navigation:** Header links, mobile drawer menu, footer link columns.
- **Announcement Bar:** Dismissible top promo banner.
- **Product Story:** Long descriptions (Strapi blocks), material & care facts, feature tiles, marketing gallery.
- **Order Page Words (`order-copy`):** Status labels and shopper instructions for all order states.
- **Policy Pages & FAQ:** Rich text accordion questions and legal terms.

---

## 4. Brand & Styling (`packages/ui/brands/boolos`)

- **Palette:** Deep Purple (`#55066b`), Dark Purple (`#3d044d`), Soft Purple (`#f2e6f5`), Lavender (`#ce90df`), Ink (`#121014`), Muted (`#6e6873`), Border (`#e7e2ea`).
- **Typography:**
  - Headings: `Oswald`, `Bebas Neue`, sans-serif (`--sc-font-heading`)
  - Body: `Manrope`, sans-serif (`--sc-font-body`)
- **Product Card Image Ratio:** `3 / 4` portrait (`--sc-product-image-ratio`).
- **Motion:** Standard Surge tokens (`--sc-ease`, `--sc-duration-fast: 150ms`, `--sc-duration: 200ms`, `--sc-duration-slow: 250ms`). Hovers never lift cards or buttons (color and shadow transitions only).
- **Square Corners:** `--sc-radius: 0`.

---

## 5. Mandatory Dev Tags (F14)

Every page, section, and control will receive stable `data-sc-id` attributes:
- Prefix: `boolos:`
- Format: `boolos:<component>__<part>:<route>`
- Tagged with `tagger(Astro.cookies, Astro.url.pathname)` from `apps/web/src/lib/dev-tags.ts`.
- Validated with `node --env-file=.env scripts/qa-dev-tags.mjs http://127.0.0.1:4321 --write`.

---

## 6. Open Questions for DC & Client

1. **Cash on Delivery (COD):** The prototype is card-first via PAYable. Should COD be enabled for Colombo or island-wide?
2. **ERP Product Codes:** Exact format for SKU/item codes in ERPNext.
3. **Instagram & WhatsApp Details:** Verify official support handles (`+94 77 123 4567` / `@boolos.lk`).

