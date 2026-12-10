# Strapi content plan

Agreed with Damitha in the section map discussion on 6 Nov 2026. Steps 1 (home, about, any new page, brand colours),
2 (FAQ, size guide, contact, track order, policies) and 3 (the shared entries) are built; the rest follows in the order
at the end.

## The rule

- **Strapi** holds everything an editor writes or chooses: wording, links, photos, menus, colours, the order of the
  sections on a page, and which products or categories a section shows.
- **The synced ERP data** (our Postgres, read through `packages/ports`) holds everything that changes with stock and
  prices: prices, discounts, counts, what is in a category, the basket and its totals.
- **Mixed** sections are set up in Strapi and filled with live numbers by the shop.
- Nothing on a page is fixed in code unless it has to be (for example the basket's sums or the sign-in form's fields).

## Every page is a list of blocks

Each page is a **Page** entry in Strapi with a title, a fixed address (slug) and a list of blocks the editor can add,
remove and drag into a new order.

- The **title** is what visitors see (in the page header, the breadcrumb and the browser tab). Changing it never
  changes the address.
- The **slug** is set when the page is made and is locked afterwards, so links and search results keep working.
- Policies (refund, privacy and so on) stay their own **Policy** type, made richer (changed on 6 Nov 2026 while
  building step 2; the earlier idea was ordinary Pages with a text block). Each policy has a title, intro, the draft
  note, sections (heading and text, with paragraphs, bullet and numbered lists, bold and links), the help card on or
  off, and SEO. Why: they keep their `/policies/<address>` addresses without a second copy at `/pages/<address>`,
  every policy has the same layout so there is nothing to arrange, and editors find them in one list. The address is
  locked once saved, as for pages.

## Shop pages keep one fixed layout

Category pages, search, the product page, basket, checkout and account keep the layout they have now: their products
and everything to do with orders come from the synced ERP data. Editors change only the words around them:

- **Collection pages**: title, intro, search wording, breadcrumb, deal strip, default sort, extra filters, top bar and
  category tabs, through **Collection settings** (built), one entry per ERP collection. Innerwear Deals is a block page
  (Page header with the deal count, then the Deal sections block), not a collection: it shows one section per deal.
- **Products**: the product title as shown, adding, hiding or reordering gallery photos, and marketing content
  (tagline, facts, long description, feature tiles, search wording), through the Product story they already have.
  Price, stock, sizes, colours, deals and anything tied to ERP orders are left alone.

## Blocks

| Block | Editor sets | Shop fills in |
| --- | --- | --- |
| Banner | eyebrow, headline, text, button, link, colours | |
| Banner pair | two banners, phone layout (side by side or stacked) | |
| Quick links | buttons: label, sub-label, link, highlighted | |
| Product grid | heading, View all link, how products are chosen (below) | products, prices, stock, deal labels |
| Category tiles | heading, View all link, which categories, in what order | "up to X% off", number of styles, fallback photo |
| Trust strip | items: title, text, icon | |
| Page header (built) | intro, breadcrumb on or off and its shorter name, line under it, links to the size tables (title comes from the page) | product count on category pages (later) |
| Text | paragraphs, bullet and numbered lists | |
| FAQ (built) | one block per group: heading, questions and answers | FAQ data for search engines |
| Size table (built) | heading, intro, shop link, table rows, product type (feeds the product page popup) | |
| Note (built) | one grey paragraph (the size guide's closing note) | |
| Contact cards / contact form (built) | card labels, address and hours lines, links; form labels and the thank-you note | the shop's WhatsApp number; the form's checks |
| Track order form (built) | labels, not-found note, WhatsApp link | the lookup and the order page |
| Help card (built) | shown or not, beside the text or across (wording is shared, see below) | |
| Shop blocks | wording around them | everything else (product details, product list, deal sections, basket, account, tracking) |

### Product grid: how products are chosen

- **Pick by hand**: a list of products, each chosen with a search box over the synced products (the picker product
  stories already use). The editor can limit the search to products on sale.
- **Automatic**: a category (or all products), optional "on sale only" and "at least X% off", a sort (newest, price
  low to high, price high to low, biggest discount, random) and how many to show.
- **Random** order (automatic grids): the block's note in the CMS says "the order changes for each visitor every 30
  minutes". The shop sends up to 24 matching products and the visitor's browser shuffles them and shows the number
  asked for, keeping that order for 30 minutes in the browser tab. It is separate from the visitor's sign-in session,
  and the page can still be cached.
- Trending and clearance grids are set up by hand for now (Pick by hand, or a category the ERP already has).

## Shared content (one entry each, used on every page)

Done (sample content version 3). The phone menu is part of the Header entry ("Header and phone menu"). Links can be
written as `whatsapp` (a chat with the shop's number) and wording can use `{whatsapp}` and `{phone}`. If the CMS has
never answered, the shop shows a header with logo, search, Account and Cart, no announcement bar, help card or footer
wording, and a basket with only the words needed to buy. Still in code: checkout's words and its empty-checkout
buttons, the deal nudges in the basket ("Add 1 more to unlock"), the WhatsApp links on the product, order, track order
and contact pages and in the policies (`content/shell.ts` whatsapp), and the address and opening hours for search
engines (`content/shell.ts` store), which need machine-readable days and times.

- **Announcement bar**: a list of messages, each with an optional link. Filled with today's demo messages.
- **Header**: menu items (label, link, optional badge, optional sub-links), the Sale label as two fields ("Sale" and
  "up to 50% off") each with its own colour, and the search placeholder.
- **Phone menu**: uses the header's menu, plus its own extra links (Account, Track order, Size guide, WhatsApp).
- **Footer**: text, link columns, service links, address, opening hours, legal line.
- **Help card**: heading, text, link. Changing it once changes every page that shows it.
- **Basket wording**: empty-basket message, button labels, delivery note. Amounts and deal messages stay from the ERP.
- **Site settings** (already there): shop name, WhatsApp and phone number, default search wording.

## Categories

Categories come from the ERP and the shop relies on that data; Strapi never creates one. A **Category content**
entry, one per ERP category, lets an editor change how one looks when that is needed, like product stories do for
products:

- the category picker (chooses an ERP category, so its address is the ERP's)
- display name (if it should read differently from the ERP name)
- tile photo and tile colour
- intro line and search wording for the category page

Category tiles, the category page header and the breadcrumb all read from it. Without an entry the ERP name is used.

## Colours

- **Brand colours** (built): a settings entry with the shop's main colours (text, background, muted text, lines,
  buttons, button text, sale, sand, steel, dark grey, text on dark). Each one sets the brand kit's colour variable on
  every page; an empty one keeps the kit's colour. Values are hex (`#RRGGBB`), picked or typed with Strapi's colour
  picker, and checked twice: by the CMS on save and by the shop before they reach its CSS.
- Colour fields on blocks (for example the header's Sale label) offer the brand colours by name, plus the picker
  with a hex box for anything else. The hex value wins when set. Done: the shared Colour component, used by the
  header menu (label and second part); the shop turns it into the brand colour variable or a checked `#RRGGBB`.

## Typed prices

Prices written in banner wording (for example "Change Packs from LKR 2,290") stay typed by editors. The CMS shows a
reminder beside those fields that the ERP price may change.

## Breadcrumb

Built automatically from the page or category title, so there is nothing to type. Renaming a page or a category in
Strapi renames it in the breadcrumb too.

## Moving today's content across

On the first start the CMS fills in every page, block and shared entry with what the code shows today, so the shop
looks the same before and after. After that, the content in code is removed. If the CMS cannot be reached, the shop
keeps showing its last copy, as product stories do now.

## Order of work

1. Done: brand colours; the Page blocks; home and about as Strapi pages (and any new page at /pages/<address>);
   product grid (by hand or automatic, random order) and category tiles; the category and collection picker.
2. Done: FAQ, size guide, contact and track order as Strapi pages (sample content version 3); the size guide page's
   tables also feed the product page popup; policies as a richer Policy type (see above). Their content files are
   gone from code (`content/info-pages.ts` keeps only the Home crumb). Left in
   code on purpose: the forms' fields and their error messages, the size guide popup's own heading and link, and the
   sitemap's fixed list of these addresses.
3. Done: the shared entries (announcement, header, phone menu, footer, help card, basket wording, shop numbers).
4. Done: Collection settings for collection pages; Innerwear Deals as a block page with deal sections (sample
   content version 4). Category settings (name and tile photo per ERP category; sample content version 5) built too.
5. Remove the old content files from code as each part moves; tests and QA on each step; staging after your OK.

## Package added

`@strapi/plugin-color-picker` 5.57.0 (same version as our Strapi), from npm, published by Strapi from
github.com/strapi/strapi. Licence: MIT (Strapi's licence file puts only folders named "ee" under a paid licence; this
package has none). It brings one new package, `react-colorful` 5.6.1 (MIT, no dependencies of its own). Installed
with Damitha's OK on 6 Nov 2026. It runs only inside the CMS admin (the editor's screen), adds no website code, and
`pnpm audit` reports nothing for either package.
