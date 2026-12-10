# Comfort Outlet against connector 0.3.0: function by function

19 Nov 2026. **Goal (DC):** check that connector 0.3.0 supports every function Comfort Outlet has today and flag each one
it doesn't. The real Surge ERP and real PAYable are left out for now; they can't be done yet.

## Since then: the shop follows Dose PR #135 (DL-464)

The ERP team answered six of these gaps in Dose PR #135 (DL-464, first numbered DL-463; branch `feat/connector-comfort-gaps`, still open and
not yet run on a bench). The shop's adapter (`packages/ports`) now follows the PR's payloads, and still works against
today's 0.3.0. The table below is the 0.3.0 test as it was run; this is what changed on the shop side:

| Row | What the shop sends or reads now | Against 0.3.0 |
|---|---|---|
| 14, paid_on | `payment.paid_on` is the day paid in the shop's calendar (`locale.timeZone`, Asia/Colombo), `YYYY-MM-DD`, never a UTC time cut to its date (`commerce.ts` `shopDay`). Deal days use the same calendar. | Works: the blocker is gone. |
| 18, billing | `billing: {name, line1, line2, city, postal_code, phone}`, top level, outside `cart` (was `bill_to`). | Ignored, as before. |
| 19, web names | Nothing is sent. The PR puts the ERP Web Listing's own title on the order line (`web_title`), so the name to show must be typed as the listing's title in ERPNext. The shop no longer sends `display_title`. | Same as before: the ERP name. |
| 24, saved addresses | A second `customer_apply` item, `kind: "addresses"`, with the whole book: `{ref, type: "delivery", default, name, phone, line1, line2, city, district, postal_code}`. The profile item no longer carries `addresses`. | Not sent: the adapter asks `health_readiness` (once an hour) and sends the book only to a site that lists `customer_addresses`. |
| 8, Pack Offers | `pack` feed rows become multi-buy deals (name from `display_name`, else "Any 3"; start and end from `on_sale_from` / `on_sale_until`), and a basket's units go to quote and order as pack lines (`pack_uid`, one `pack_instance_id` per pack). Only products without sizes: the connector refuses a pack that holds a size. | Works, without name or end date. |
| 4, low stock | Nothing to change: the shop shows the band the connector works out, and never passes `low_band_at`, so the channel's new "Low Stock At" applies. | 12, as before. |

Still open on the shop side: a shop whose feed cursor is already past an old `pack` row only sees that offer after it is
next saved in ERPNext. The ERP team's own open points (bench run, release number, Pack Offer days on the platform's
`/catalog`) are in DL-464.

## PR #135 bench test (19 Nov 2026)

**Result: everything passes.** The PR's connector was run on a fresh local bench, against the shop's adapter as of
commit `a647837`.

**How:**
- The PR came in by a read-only fetch, into its own worktree `J:\0-Surge\SurgeCloud-Dose of island\Dose-pr135` at
  `b93101c8`. Nothing was pushed or commented on GitHub.
- The bench is the Docker project `clonemalone-pr135-bench`: port 46970, site `pr135.localhost`, network
  `clonemalone-pr135-erp`.
- It uses the existing image `clonemalone-gate/bench:0c9e49290a48d1d8`, with the PR's
  `platform/connector/storefront_connector` mounted over the image's copy. The image copies the connector in and
  doesn't pip-install it, so this matches an image built from the PR. Nothing was downloaded.
- `bench migrate` ran, then the sample catalogue was seeded (`co_seed.py`), then `co_pr135.py`, which adds:
  - the socks listing titled "Everyday Ankle Socks" (the Item's name is "Ankle Socks");
  - Pack Offer "Sock week" (3 for 1,500, from yesterday to three days ahead);
  - Pack Offer "Last week's pair" (2 for 1,000, ended yesterday);
  - the channel's Low Stock At set to 25.
- The recipe is in `J:\0-Surge\SurgeCloud-Comfor-Outlet\pr135-bench`.

| # | Check | Result | Evidence |
|---|---|---|---|
| 0 | `bench migrate` with the PR | pass | Migrate finished; the PR's "every field exists after migrate" check passes. |
| 0 | The PR's own bench half, `test_go_live_gaps.run` | **pass, 20 of 20** | Includes the two bench checks: the fields after migrate, and a saved address book added, changed and removed. |
| 1 | Card order with `paid_on` as a plain Colombo day | pass | `SAL-ORD-2026-00001` placed. Sales Invoice `ACC-SINV-2026-00001` has posting date 2026-11-19. |
| 1 | `paid_on` as a UTC timestamp is refused | pass | Refused by name (`paid_on_not_a_day`). No Sales Order and no ledger row were written. |
| 2 | Billing address | pass | "Bill to" is set on the Sales Order and the Sales Invoice. The Address `<order uid>-Billing` is type Billing, titled by the order uid and linked to no Customer (0 links). The Web Tax Invoice prints "Bill to" and the name, without the phone. |
| 3 | Saved addresses | pass | The adapter sent the book only after `health_readiness` listed `customer_addresses`. Each entry became Address "Web shop address <8 characters of id>-Shipping", **Disabled**, linked to the shopper's Customer, with the default marked. When the next sync removed one entry from the book, that Address was deleted. |
| 4 | Web names on order lines | pass | Each line has the listing's own title in "Name on the web shop": "Cotton Tee" (Item name "Cotton Tee-M-NAV") and "Everyday Ankle Socks" (Item name "Ankle Socks"), on the Sales Order, Sales Invoice and Delivery Note. The delivery line has none. The Web Delivery Slip and the Web Tax Invoice each print "On the web shop" twice, once per titled line. |
| 5 | Pack name and days reach the shop | pass | Deals: "Sock week", "Buy 3 for LKR 1,500", 2026-11-18 to 2026-11-22. "Last week's pair" ended 2026-11-18, so the shop's `activeDeals` hides it. |
| 5 | A pack on sale, quoted as pack lines | pass | 3 socks quote at LKR 1,500 (3 × 600 is 1,800). On the order, the socks line carries the pack instance at rate 500. |
| 5 | A pack out of its dates is refused at quote | pass | The ended pair sent as pack lines was refused: "pack ... is not on sale: it ended on 2026-11-18". On today's date the adapter leaves the ended pack out by itself (2 socks quote at the full LKR 1,200). |
| 6 | Low-stock level comes through | pass | CO-TEE-NAV-S holds 20 and shows `low` (level 25; it showed `in_stock` at the old 12). |

**Notes from the run:**
- The Customer the connector made is named after the shopper ("Test Shopper"). That comes from this site's
  customer naming, not from the PR.
- The bench is stopped, not deleted.

## How it was tested

- **My own local bench:** Docker project `clonemalone-cotest-bench`, port 46960, site `cotest.localhost`, merchant
  `comfort-outlet`, channel `comfort-outlet-web`. It runs the existing image `clonemalone-gate/bench:0c9e49290a48d1d8`
  (ERPNext with connector **0.3.0**; nothing was downloaded), started with a copy of the outside-erp recipe in
  `J:\0-Surge\SurgeCloud-Comfor-Outlet\cotest-bench`. The Dose-dosecopy clone and the other benches weren't touched.
- **Signing:** the platform keys (read, quote, orders, writeback) were made for this test only. The site made its own
  connector key, and signing is on.
- **Test data:** `cotest-bench/co_seed.py` holds a sample catalogue:
  - a tee with 3 sizes × 2 colours, including one sold-out size and one with low stock;
  - socks;
  - a 3-for-1,500 Pack Offer;
  - brand "Comfort";
  - Men, Women and Basics collections;
  - a delivery zone (LKR 450) and a pickup store.
- **The shop's side:** the shop's own ERP code (`packages/ports`, storefront adapter, unchanged) ran through scripts. The
  Astro pages weren't run: they only read what these calls return.
- **Refund:** done in ERPNext the way staff would do it (`co_refund.py`: Delivery Note, credit note, Payment Entry
  "Pay").

"Run" means it was called against the bench and the result checked in ERPNext. "Read" means it comes from reading the
code only.

## Function table

| # | Function | 0.3.0 | Proven by | Gap to flag |
|---|---|---|---|---|
| 1 | Browse: product list, product page | yes | run | None. Products, titles, prices and descriptions arrive through the change feed. |
| 2 | Product with variants (size and colour) | yes | run | None in the connector. ERP data: the attributes must be named exactly as the shop expects (Size, Colour), because swatches match on the "Colour" option. |
| 3 | Prices and was-prices (compare-at, sale filter) | yes | run | None. Price and compare-at come per variant. |
| 4 | Stock bands (in stock / low / sold out) | yes | run | None. Low comes at 5 units (default threshold 12) and sold out at 0. The per-shop threshold isn't sent (request 7): the shop could pass `low_band_at` on stock_sweep. |
| 5 | Stock goes down after an order | yes | run | None (20 → 18 after an order of 2). |
| 6 | Collections and filters (Men / Women, category) | yes | run | None. Men/Women arrive as collections and the shop maps them to tags. Search, sort and filters work on this data inside the shop. |
| 7 | Brand | yes | run | None (`vendor` = Item.brand). |
| 8 | Pack Offer (multi-buy deals) | **no, on the shop side** | run | The ERP sends a `pack` feed row, but the shop's storefront adapter ignores it: it skips pack listings (`backend.ts:362`), never builds `deals`, and always sends `pack_uid: null`. Multi-buy deals only work on the mock today. Shop fix: read `pack` rows into deals and send pack lines. End date and name are still missing in the ERP (request 6). |
| 9 | Delivery options and fee | yes | run | None (zone fee 450, lead time 2 days). ERP data: the channel needs a delivery item, or every quote is refused. |
| 10 | Pickup in store | yes | run | None (fee 0). |
| 11 | Cart quote (totals) | yes | run | The quote prices a sold-out size and more than the stock without refusing. The shop's own check (`commerce.ts:1025`) is the only stop. |
| 12 | Checkout: PAYable payment start | not testable here | read | The bench has no `os_ipg`, and the gateway is off. The connector's code takes the shop's fields (`payments/contract.py`). Waits for real PAYable (left out for now). |
| 13 | Payment status | yes | run | None (`none` for an unknown reference). |
| 14 | **Place order (card)** | **partly** | run | **Blocker.** The shop sends `paid_on` as a full timestamp (`commerce.ts:349`, `2026-11-19T12:06:09Z`). 0.3.0 writes it into the invoice's posting date and ERPNext refuses it, so every order fails with a 500 and the shop shows "not answering". With a plain date the order goes through: Sales Order, Sales Invoice and Payment Entry are all submitted, and the order number, note, ship-to and delivery line are all there. Fix one side: the shop sends the date only (Sri Lanka date), or the connector reads the date part. |
| 15 | Order replay (same order sent twice) | yes | run | None (`replay: true`, no second order). |
| 16 | Order speed | partly | run | The first order took 16.7 s against the shop's 20 s timeout (`backend.ts`, `timeoutMs` 20,000). A slower ERP would time out and the shopper would see an error for an order that was in fact placed. Suggest a longer timeout for place_order only. |
| 17 | Sold-out at order time | partly | run | The ERP accepted an order for a size with 0 stock (SAL-ORD-2026-00002). Only the shop's own check stops it; two sales of the last unit can both go through. Flag to the ERP team. |
| 18 | Billing address | **no** | run | `bill_to` is sent and dropped without an error: no billing address on the order or the Customer (request 1). |
| 19 | Website names on order lines | **no** | run | `display_title` is sent and dropped: the order line shows the ERP name ("Cotton Tee-S-NAV") (request 2). |
| 20 | Order tracking (placed / shipped / returned / refunded) | yes | run | None. `placed` after the order; after the Delivery Note, credit note and refund: `refunded`, with shipped and returned dates. Courier tracking numbers came back empty (none set in ERPNext). |
| 21 | Refund | yes | run | None. A credit note plus Payment Entry "Pay" shows as `refunded` on the shop. Refund emails weren't tested here. |
| 22 | Account sign-up (ERP Customer made or linked) | yes | run | None (matched by email, Customer linked). |
| 23 | Profile edits (name, phone) | **partly** | run | Edits apply, but `revision` is ignored: an older edit sent later overwrote a newer one (revision 1 after 2, name went back to "Old Name"). Request 3. |
| 24 | Saved addresses (address book, default billing/delivery) | **no** | run | `addresses` are sent and dropped; the Customer gets no address (request 3). |
| 25 | Product photos | not needed (request 4 closed, 4 Dec 2026) | run | No images in the feed and no `listing_image` read. The ERP team won't add photos: editors upload each product's photos to its Product story in Strapi (decisions.md, 2026-12-04). |
| 26 | Colour swatches | no (by design) | run | Colour names only. The shop takes the hex from Strapi (request 9). |
| 27 | Cash on delivery | yes in 0.3.0, off in the shop | read | `pay_later.py` takes `payment.method`. The shop has COD switched off (`checkout.ts:103`) and never sends a method. A shop change, if DC wants COD at launch. |
| 28 | Back-in-stock list, request id | yes in 0.3.0, not used | read | New in 0.3.0 (`stock_alert_apply`, `X-Request-Id`). The shop has neither; optional. |

## For the ERP team: what each request is for

Each item says what it does, why the shop needs it, and what goes wrong without it.

- **Payment date (row 14):** lets an order be saved when the shop sends the payment time with the date. Why: the
  payment provider gives a full date and time. Without it every card order fails and the shopper is told the shop is
  not answering. Either side can fix it; on the ERP side, keep only the date part.
- **Refuse sold-out items when an order is placed (row 17):** the ERP checks stock again as it saves the order. Why: two
  shoppers can buy the last unit at the same moment. Without it the shop sells stock it doesn't have and staff must
  cancel.
- **Faster first order (row 16):** saving an order should stay well under 20 seconds. Why: the shop gives up waiting at
  20 seconds. Without it the shopper sees an error for an order that was in fact placed, and may pay twice.
- **Billing address (row 18, request 1):** lets a customer bill to a different address than delivery. Why: business
  buyers and gifts. Without it the ERP invoice shows the wrong address.
- **Website names on order lines (row 19, request 2):** keeps the name the shopper saw on the website on the order
  line. Why: the shop may call a product something friendlier than the ERP's item name. Without it the invoice and
  packing slip show a name the shopper doesn't recognise.
- **Newest profile edit wins (row 23, request 3):** the ERP keeps a shopper's latest change, not whichever arrived last.
  Why: edits can arrive out of order when the network is slow. Without it an old name or phone number can come back.
- **Saved addresses (row 24, request 3):** copies the addresses a shopper saves in their account to their ERP customer,
  with which one is for billing and which for delivery. Why: staff see the same addresses the shopper sees. Without
  it staff must ask the shopper again or type the address by hand.
- **Pack Offer end date and name (row 8, request 6):** a start date, an end date and a display name on each Pack
  Offer. Why: the shop shows "ends Sunday" and names the deal, like "3 for 1,500". Without it deals run until someone
  turns them off, and the badge can't say what the deal is.
- **Low-stock level per shop (row 4, request 7):** each shop sets the number at which "Only a few left" shows. Why:
  a shop with small stock and a shop with big stock need different numbers. Without it every shop uses 12.
- **Product photos (row 25, request 4):** the ERP sends each product's photos (an images list in the feed, plus a
  `listing_image` read), and the shop copies them to its own storage. Why: staff add photos once, in the ERP, and every
  shop gets them. Without it, photos have to be uploaded again in each shop's CMS. Status: closed 4 Dec 2026, the ERP team won't add it; photos are uploaded in Strapi.
- **Colour swatches (row 26, request 9):** suggest it stays optional. The shop keeps colour dots in its own CMS. Only
  needed if staff want to set colours in the ERP.
- **Brand and Men/Women (rows 6, 7, requests 5 and 8):** already in 0.3.0. ERP data only: fill in each item's brand, and
  make "men" and "women" web collections. Why: the shop's brand and Men/Women filters read them. Without them those
  filters are empty.
- **Setup data (rows 2, 9):** name the size and colour attributes "Size" and "Colour", and give the channel a delivery
  item. Why: the colour dots match on the name "Colour", and the delivery fee is posted as that item. Without the
  delivery item every quote is refused.

## Flags, in order

1. ~~**Every card order fails today** (row 14)~~: fixed on the shop side, `paid_on` is a day (see "Since then").
2. ~~**Pack Offers don't reach the shop** (row 8)~~: the adapter reads them now (see "Since then").
3. **Billing address and saved addresses are dropped** (rows 18, 24) until a connector with PR #135 is installed (the
   shop already sends both in its shape), and **older profile edits can win** (row 23, not built in PR #135).
4. **Order-line names** (row 19): PR #135 keeps the ERP listing's own title, not the shop's CMS name.
5. **Order timing and stock** (rows 16, 17): the first order is close to the timeout, and the ERP doesn't refuse a
   sold-out size.

Also left out for now, at DC's request: the real Surge ERP install and real PAYable.

## The bench

The bench is stopped, not deleted (data kept in its volumes). Start it again:

```powershell
docker compose -p clonemalone-cotest-bench --env-file J:\0-Surge\SurgeCloud-Comfor-Outlet\cotest-bench\bench.env -f J:\0-Surge\SurgeCloud-Comfor-Outlet\cotest-bench\compose.yml start
```

The test scripts and the test-only keys are in this session's scratchpad (`cotest`), not in the repo. The connector
login the bench handed over is in `cotest-bench\handover\from-site` (owner-only file, local test login only).
