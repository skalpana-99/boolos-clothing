# packages/ports

"Ports" is the one place in the repo that knows about the ERP (the system that holds products, stock and orders). The website calls ports functions. It never talks to the ERP any other way.

There is one **contract** (a fixed list of functions) and two **adapters** (ways to fill it):

- **mock**: everything in memory, plus a fake payments.lk payment page. For local work, demos and QA. Built and working.
- **storefront**: the commerce core plus the ERP team's `storefront_connector` (connector-repo), chosen on 3 Nov 2026 (decisions.md). Built in `src/storefront`: `envelope.ts` and `packing.ts` are Dose's envelope package (requests AND replies are signed, ES256), and `backend.ts` is the adapter. Set `PORTS_ADAPTER=storefront` with `ERP_BASE_URL`, `ERP_SITE`, `ERP_API_KEY`, `ERP_API_SECRET` and `ERP_STOREFRONT_KEYS`; the merchant and channel come from `site.config.json` `erp`. See "The storefront adapter" below.

Our own first ERP connector (the `connector` adapter, its harness and its local test ERPNext) was removed on 14 Dec 2026: nothing deployed used it since the storefront adapter (3 Nov).

Test it: `pnpm test` in this folder (Node's built-in test runner).

## The contract (`src/contract.ts`)

The `Ports` interface. Every call that touches a shopper takes a `ShopperContext` (the session id from the website's signed cookie).

Catalogue:
- `getProducts(opts?)`: list products, optionally by collection and limit.
- `getProduct(handle)`: one product, or `null`.
- `getCollections()`: all collections.
- `getCollection(handle)`: one collection, or `null`.
- `browse(query)`: search, filter and sort on the server (whole-word search on name, brand and type; size and colour
  match options in stock only; brand, type, tags, price band, reduced only, minimum discount; sold-out last), with the
  filter values (facets) of the list before filtering.
- `getDeals()`: deals running today. Products may have `options` and `variants` (each variant is its own sellable item
  with a uid, price, compare-at price and stock band); shoppers only ever see a stock band.

Cart (basket):
- `getCart(ctx)`: the shopper's open basket.
- `addToCart(ctx, {handle, qty, variant?})`: add a product; `variant` (its uid) is required when the product has variants.
  The basket carries `discounts`, `discountMinor`, `totalMinor` and `nudges` from bundle deals ("any 2 for X"): priced
  here on the server, a unit joins at most one deal (deals in list order), packs never join.
- `updateCart(ctx, {lineId, qty})`: change a quantity. Quantity 0 removes the line.
- `removeFromCart(ctx, lineId)`: remove a line.

Checkout:
- `getDeliveryOptions(ctx)`: the delivery and pickup choices.
- `getContact(ctx)`: the saved contact details, or `null`.
- `setContact(ctx, contact)`: check and save contact details. `address` is the shipping (delivery) address;
  `billingAddress` is the billing address.
- **Signed-in customers (DN-15)**: `quoteCheckout` and `startPayment` refuse with `email_unverified` until the email is
  confirmed, and with `address_missing` (`field`: `billing` or `shipping`) until the account has a default billing and a
  default shipping address and the contact carries a `billingAddress`.
- **Guests (DC, 4 Nov)**: `quoteCheckout` and `startPayment` refuse with `address_missing` (`field`: `billing`) until
  the contact carries a `billingAddress`; no confirmed email is needed. Guest checkout is always
  on (DN-16, corrected: there is no switch).
- **Every guest order gets an account (DN-16)**, on password sites. When a guest order (no customer on it) is confirmed,
  in the same step that sends the confirmation email (once per order, safe on retries):
  - an account already has the email (any case): the order goes on it, with no new link (DC, 3 Nov: the link goes
    once, with the first order). The confirmation email says "Sign in to see this order in your account", or, for an
    account still without a password, to ask for a link with "Forgot password". If it has a password but its email was never
    confirmed, the order stays a guest order (`guestAccount.status: 'unconfirmed'`): anyone can sign up with an email
    they don't own, and that account must not see the order.
  - else a new account is made from the checkout contact: first and last name, email, mobile (left empty when it is
    already on another account: one account per mobile), no password, email unconfirmed, no consent yet,
    `createdFrom: 'guest-order'`. The order goes on it and the ERP customer sync is queued (an account in
    `customer_apply`).
  - the one setup email goes right after the first order's confirmation: `<siteOrigin>/account/setup?token=…`. Lost or
    run out: "Forgot password" sends a new setup link (no separate resend). The mock shows it to devs
    through its outbox (the order page reads it from there), never from the store.
  - nothing here can fail the order: an error is logged (order number and a reason code only) and the order stays
    confirmed. A failed setup email is tried again on a later status check.
  - `getOrderStatus` fills in `accountSetupPending: true` on the order that made the account, while it has no password.
  - a password account whose email is not confirmed (never, or not since it changed) sees no orders: `getMyOrders`
    lists none and its signed-in session doesn't open them (the order page link with its token still works).
  The billing address goes to the ERP with the order (`billTo`) and to the payment gateway's billing details.
- `setFulfilment(ctx, {optionId})`: choose delivery or pickup.
- `quoteCheckout(ctx)`: hold the stock and price the basket.
- `startPayment(ctx, {quoteId, returnUrl})`: create the order (awaiting payment) and say how to pay.
- `getOrderStatus(orderId, access)`: ask for the truth, settle a confirmed payment, return the order. Opens with the
  order token, the same session, or the signed-in customer who placed it.
- `trackOrder(ctx, {number, mobile})`: a guest finds an order by its number and the checkout mobile. Unknown number and
  wrong mobile get the same `not_found`. Limits: 10 lookups per session per hour, and 5 wrong mobiles per order number,
  after which that number answers `not_found` for an hour even with the right mobile (so numbers can't be walked for one
  mobile). The site edge should also limit the route per IP address.
- `getMyOrders(ctx)`: the signed-in customer's orders, newest first.

Customer:
- `signIn(ctx, input)`: the method must match the site's `commerce.signIn`.
  - `{method: 'email-code', email, code?}`: with no code, sends a 6-digit code. With a code, signs in (and confirms the email).
  - `{method: 'password', login, password}`: `login` is the email. **Mobile sign-in is off for now (DN-15)**: one switch,
    `MOBILE_SIGN_IN` in `contract.ts` (or the `mobileSignIn` option of `createCommerce`), turns it back on; while off, a
    mobile as the login gets the same `login_invalid` as a wrong password, and a reset asked by mobile answers `sent`
    without mailing.
- `signOut(ctx)`: sign out (this session only).
- `getCustomer(ctx)`: the signed-in customer, or `null`. Password accounts also carry `name` ("first last") and `phone`
  (E.164). Every customer carries `emailVerified`.
- `register(ctx, {firstName, lastName, email, mobile, password, confirmPassword, consent: {accepted: true, version}})`:
  password sites (DN-15). `confirmPassword` must equal `password` (`invalid_input`, field `confirmPassword`); the consent
  tick must be given (`invalid_input`, field `consent`) and is stored with its wording `version` and the time
  (`consent: {version, acceptedAt}`). Always answers `{status: 'check_email'}` and signs nobody in, so it never tells
  whether the email has an account (DC, 3 Nov). A new email: makes the account (email unconfirmed) and emails a link
  `<siteOrigin>/account/verify?token=…` (the mock also returns it as `devLink`). A taken email: that inbox gets "You
  already have an account" with the sign-in and "Forgot password" addresses and NO link (DC, 4 Nov), at most 3 an
  hour per account; the password typed is not used. A taken mobile: the account is made
  without it (one account per mobile; add one later on the profile). The mobile is not checked by a code.
- `verifyEmail(ctx, {token, password?})`: confirms the email the link was sent to and returns the customer, but only for
  the account's owner: this session is already signed in to the account, or `password` is the account's password (then
  this session is signed in; wrong tries count toward the usual lock). Otherwise `forbidden` with field `password`, and
  nothing changes: someone who signed up with another person's email can't get it confirmed by that person clicking
  the link (that person uses "Forgot password": the reset confirms the email and signs everyone else out). Unknown,
  used, expired (24 hours) or for an email the account no longer has: `token_invalid`.
- `resendVerification(ctx)`: the signed-in customer gets a new link (`{status: 'sent'}`, mock: `devLink`), or
  `{status: 'already_verified'}`. At most 3 confirmation emails per account per hour, sign-up and email changes included
  (`too_many_tries`). An unconfirmed account can sign in (to see the reminder and resend) but cannot check out.
- `requestPasswordReset(ctx, {login})`: password sites. Always answers `{status: 'sent'}`, account or not. When there is
  an account, emails a link `<siteOrigin>/account/reset?token=…` (the mock also returns it as `devLink`); an account
  with no password yet gets a setup link instead. At most 3 link emails an hour per account (quietly).
- `resetPassword(ctx, {token, password})`: password sites. Sets the new password, signs this session in and signs the
  account out of every other session.
- `setupAccount(ctx, {token, password, confirmPassword, consent: {accepted: true, version}})`: password sites (DN-16).
  Finishes an account a guest order made: sets the password (same rules as sign-up), confirms the email (the link
  proves it), keeps the consent, ends the account's other setup links, signs this session in, signs every other session
  out and queues the customer sync (`emailVerified: true`). Unknown, used, expired, or the account already has a
  password: `token_invalid`. `confirmPassword` mismatch or no consent: `invalid_input` with `field`. 10 tries per session
  an hour.
- Accounts with no password yet (DN-16): `register` with their email gets the same `check_email` answer as any email
  and the inbox is mailed a setup link; `requestPasswordReset` sends a setup link in place of a reset link (the same
  `sent` answer); password sign-in gives the normal `login_invalid`.

**Account limits, and what they don't cover.**
- 5 wrong passwords lock the account's password sign-in for 15 minutes, whichever login (email or mobile) was used. So
  anyone who knows an email or mobile can lock that account for 15 minutes: an accepted trade-off; a reset ends the lock.
- Sign-ups and reset requests are limited per session (5 an hour); link emails per account (3 an hour: reset and setup
  links together; confirmation links 3 an hour). Link emails per IP address: `LIMITS.LINK_EMAILS_PER_IP_PER_HOUR` (30)
  when the site passes `ctx.ip` (sign-up, "forgot password", "send the link again"). `clientIp()` works it out: behind
  N trusted proxies (`TRUSTED_PROXY_HOPS`, 1 on Railway) the address N entries from the right of X-Forwarded-For
  (entries further left are the client's own and never used); with none, the connection's address. When it can't
  tell, no IP (never the proxy's address, which every shopper would share).
- Reset requests wait for the mailer only when the account exists, so their timing can hint at which accounts exist.
  Sending without waiting would close this; noted, not done. Sign-up sends an email in both cases, so its timing is
  close.
- Emails (confirmation, setup links) are sent after the `customers` lock is released: the link is saved under the lock,
  the mail goes after it, so a slow mail server never holds up other accounts. A failed confirmation email after
  sign-up or an email change leaves the email unconfirmed ("Send the link again" sends a new one).
- A password reset link keeps the email it was sent to; opening it confirms that email, if the account still has it.
- Emails are confirmed by a link (DN-15); mobiles are not checked by a code.

Profile and saved addresses (signed-in customers; `forbidden` when signed out):
- `updateProfile(ctx, {firstName, lastName, email, mobile, currentPassword?})` (or `name` in place of first and last,
  split at the first space): the name can always change. A new email or mobile needs `currentPassword` (missing:
  `invalid_input` with `field: 'currentPassword'`; wrong: `login_invalid`, counted toward the same 5-try lock as sign-in)
  and must not belong to another account (`account_exists` with `field`). A new email starts unconfirmed: older links
  stop working and a new one goes to the new address (quietly skipped past the hourly cap).
- `changePassword(ctx, {currentPassword, newPassword})`: password sites. Older reset links stop working, and the account
  is signed out of every other session (this one stays in).
- `listAddresses(ctx)`, `saveAddress(ctx, {id?, label?, name, line1, line2?, city, district, phone, isDefault?,
  defaultShipping?, defaultBilling?})`, `deleteAddress(ctx, id)`, `setDefaultAddress(ctx, id, role?)`: at most 10
  (`address_book_full`). Each address carries `defaultShipping` and `defaultBilling` (DN-15; `isDefault` is the same as
  `defaultShipping`, kept for older callers). Each role has exactly one default once there are addresses: the first
  address is the default for both; `role` is `shipping`, `billing` or `both` (the default); deleting an address that
  holds a role passes it to the oldest other one. Addresses saved before billing existed: the old default is the
  default for both. Someone else's address id gives `not_found`.
- `flushCustomerSync({limit?})`: sends queued customer changes to the ERP (see below). For the site's worker.

**Customer sync (site -> ERP).** The customer record belongs to the ERP (ERP Customer + Addresses). Every register,
profile change and address change is saved in the site's store first, then the customer's row in the `customer_sync`
outbox gets a new revision and `ErpBackend.upsertCustomer` is tried at once (the shopper waits at most 1.5 s, and the
change stands even if the ERP is down). A failure stays queued: 30 s, then doubling, at most 6 hours apart, retried by
the next account action and by `flushCustomerSync`. Each send carries the current profile and the full address book
(`customerId, revision, editedAt, name, email, phone, emailVerified, addresses` with each address's `defaultShipping`
and `defaultBilling`), so a late retry never sends old data. `editedAt` is when the shopper made the change on the site
(kept on the sync row when the revision rises), not when it was sent: the ERP keeps whichever is later, the shopper's
edit or a staff edit in the ERP. The storefront adapter sends `revision`, `edited_at` and the whole address book to
`customer_apply` (an older revision answers `stale`; ids missing from the book are disabled in the ERP). Confirming the email is a change (sent again). Password
hashes, lock-outs, reset and confirmation tokens, the consent record and sessions are never sent. The ERP's answer (`erpRef`) is kept on the customer.
TODO: the per-site worker calls `flushCustomerSync` every minute or so; the ERP connector must add `customer_upsert`.

Errors are `PortsError` with a stable `reason` code (for example `out_of_stock`) and an HTTP status. The website maps codes to friendly messages.

## The rules every adapter keeps

- **Money is whole minor units** (cents) plus a currency code. Never decimals. Rs 450.00 is `45000`.
- **A stock hold lasts 12 minutes.** `quoteCheckout` holds the stock. Any change to the basket drops the hold.
- **A quote is valid for 15 minutes.** If it expires, or the basket or details change after it, the shopper must review again.
- **A payment only counts when it is confirmed.** The return page proves nothing. The ports ask the gateway or ERP for a verified result.
- **One order per cart.** While an order is being paid, the basket is closed. A declined or expired payment opens it again.
- **Placing the order in the ERP is safe to repeat.** It is keyed by the order id, so a retry gives one ERP order, not two.
- **Return URLs must be on the site's own origin** (`siteOrigin`). Any other address is refused.
- **A confirmed order sends one confirmation email** with a secret link to the order page.
- Other limits: 50 lines per basket, 99 per line, sign-in codes last 10 minutes with 5 tries.
- **Passwords** live only in the site's own store, as a salted scrypt hash (Node's `crypto.scrypt`, a random 16-byte salt
  each, compared in constant time). At least 8 characters. 5 wrong tries lock that account's password sign-in for 15
  minutes (unknown logins lock the same way, so a lock tells nothing). One message for an unknown login and a wrong password.
- **Reset links**: a random 32-byte token; the store keeps only an HMAC of it. Single use, 30 minutes, and dead once the
  password changes. Email only (DN-15).
- **Account setup links** (DN-16): the same kind of token (HMAC only, store table `account_setups`), single use,
  `LIMITS.ACCOUNT_SETUP_HOURS` (168: DC, 3 Nov: single use, 7 days), dead once the account has a password. One with the
  first guest order; later ones only by "forgot password" or sign-up, within the 3-an-hour link cap.
- **Email confirmation links**: the same kind of token (HMAC only, store table `email_verifications`), single use,
  `LIMITS.EMAIL_VERIFY_HOURS` (24), and only for the address it was sent to. `LIMITS.EMAIL_VERIFY_SENDS_PER_HOUR` (3) per account. At most 5 reset requests and 5 sign-ups per session per
  hour, and at most 3 reset emails per account per hour (more requests still answer "sent").
- Shoppers see a stock band (`in_stock`, `low`, `out`, `preorder`), never a stock number.
- Shopper passwords or cards never reach the ERP.

## Layers

```
contract.ts            the functions and rules above
  -> src/core/commerce.ts   the commerce core: baskets, holds, quotes, orders, sign-in. Shared by both adapters.
       -> src/core/backend.ts   ErpBackend: the short list the core needs from "the ERP side"
            -> src/mock/backend.ts   the mock implementation (catalogue in mock/catalog.ts)
            -> src/storefront/backend.ts  the ERP team's storefront_connector (signing in storefront/envelope.ts)
```

`ErpBackend` has six functions: `catalogue`, `deliveryOptions`, `quoteCart`, `initiatePayment`, `paymentStatus`, `placeOrder`, plus the optional `upsertCustomer` (customer sync). Each one is something the real ERP connector must offer.

Shopper state (sessions, baskets, holds, quotes, orders, sign-in codes, customers) lives in a `Store`. Today that is `MemoryStore`, so it is lost on restart. The `Store` interface is there so a database store can replace it.

The core keeps the catalogue for 30 seconds, and keeps serving the last good copy if the backend fails.

## The mock gateway flow

The mock acts like payments.lk (the shop's payment gateway):

1. `startPayment` makes a payment reference and answers a hosted page address, as payments.lk's checkout does.
2. The browser goes to that page, `/mock-gateway/pay` (with a signed check value). A tester clicks Pay or Decline. No card is asked for.
3. The page makes a signed **notice** (a message saying "paid" or "declined") and hands it to the gateway. Signatures use SHA-512 with a local secret. A notice with a bad signature, or the wrong amount or currency, is ignored. "Paid" is final.
4. The shopper goes back to `/checkout/return`. That page asks `getOrderStatus` for the truth and refreshes until the order is confirmed.
5. When a verified paid notice matches the order total, the order becomes `paid`, then is placed in the mock ERP and becomes `confirmed`. A paid notice for the wrong amount makes the order `needs_review`.

If the ERP is down at that moment, the order stays `paid` and is placed on a later status check.

Order states: `awaiting_payment`, `paid`, `confirmed`, `declined`, `expired`, `needs_review`.

## payments.lk

With a real ERP the shop pays through payments.lk, run by the ERP like PAYable was: the connector holds payments.lk's
keys, makes the hosted checkout (`payment_initiate` answers `{kind: 'redirect', url}`), receives payments.lk's webhook,
answers `payment_status` by asking payments.lk itself, and refuses `place_order` for a payment payments.lk has not
confirmed. The storefront adapter only sends the shopper to the page, and only to a payments.lk https address. See
`docs/payments-lk.md`.

## The mock cannot run in live

`createPorts` throws if you ask for the mock with `environment: 'live'`. The settings file check also refuses it (see `packages/site-config`). The mock also exposes test helpers (`mock.gateway`, `mock.outbox` for fake emails, `mock.faults` to make the fake ERP fail).

`createCommerce` refuses a `secret` shorter than 32 characters.

## Tests

`test/` covers the basket, checkout (quotes, holds, payments, declines, expiry, ERP down, forged notices) and sign-in. Run `pnpm test`.

## The storefront adapter

What it calls on the connector, and with which key (each request is signed with `<merchant>.platform-<scope>`):

| Ports | Connector method | Scope |
|---|---|---|
| `catalogue`, `deliveryOptions` | `feed_changes`, `stock_sweep`, `price_projection`, `variant_sweep` | read |
| `quoteCart` | `quote_cart` | quote |
| `initiatePayment` | `payment_initiate` | quote |
| `paymentStatus` | `payment_status` | read |
| `placeOrder` | `place_order` | orders |
| `upsertCustomer` | `customer_apply` | writeback |

- **Replies are checked.** A reply is read only when it is signed by the site's own `connector` key, for this site
  and merchant, and carries the nonce (one-time id) of our request. Anything else is refused as `erp_refused`.
- **The key blob** (`ERP_STOREFRONT_KEYS`, JSON): the platform private keys for the four scopes, plus the connector's
  PUBLIC key. A blob holding the connector's private key, another merchant's key, or no connector key is refused.
- **Catalogue.** The change feed is kept in a feed store and read on from the saved sequence number (the cursor). Prices are ERPNext's own (`price_projection`), stock is a band (`stock_sweep`), sizes and
  colours come from `variant_sweep`. Pictures come from the CMS, never the ERP. Packs are not shown (Comfort Outlet
  uses deals).
- **Deal labels** (connector `deal_labels`, DL-498). A `price_projection` row may carry `deal: {label, rule,
  promotional_scheme?, valid_upto?}`, the name of a Pricing Rule or Promotional Scheme running for every shopper today.
  With `erp.dealLabels: true` in `site.config.json` (default off) it becomes the product's `dealLabel` (`{text,
  validTo}`): a badge on the product card and page, unless a shop deal already has one, hidden after `validTo` on the
  shop's calendar. Product-level only (the connector puts no deal on size prices). A connector without it, or whose read
  failed (`deal_labels_failed`), sends no `deal`, so no badge; each sweep replaces the last, so a badge never outlives
  its promotion.
- **The All products order** (connector `all_products_order`, DL-502). The ERP's reserved Web Collection `all` arrives
  as `{all_order: {channel, members}}` on a collection feed row, kept as one `allOrder` row. With it, the catalogue has
  an `all` collection of every product: the ERP's order first, the rest after in their own order, and that product order
  is every listing's tie-break. An `all` collection sent the old way is then left out. Without it (connector 0.3.0, or
  the record deleted, unlisted or empty) the catalogue is as before.
- **The feed sync job** (`storefront/sync.ts`, DC 3 Nov 2026: inside the shop server, no separate worker). It runs
  every `erp.feedSync.intervalSeconds` (default 60; `enabled: false` turns it off and pages pull on read). The feed is
  kept in the shop's Postgres (`storefront/pg-feed-store.ts`: `shop.erp_feed`, `erp_items`, `erp_sweeps`), so pages
  never wait on the ERP. Only one copy of a shop syncs at a time (a Postgres advisory lock). Each feed page is saved
  with its cursor, so a run that dies carries on from the last whole page. A run has a time limit, is logged when it
  fails or is slow, and the next run waits longer after failures (up to 15 minutes). It starts on the server's first
  request (the `/livez` health check). `/healthz/stats` carries `erpSync`; the monitor opens `erp_sync` after 15 minutes
  without a good run. On Railway, keep "App Sleeping" off for a shop: a sleeping server does not sync.
- **Sizes.** A size's uid is `<listing uid>~<item code>`; the connector gets the template listing and `variant`.
- **Delivery.** A delivery zone is one option (`zone:<id>`), a pickup location another (`pickup:<id>`). A quote sends
  one of the zone's districts (every district in a zone has the same fee); an order sends the district shipped to.
- **Order ids** are UUIDv7 (`core/uuid7.ts`), because the connector's order ledger refuses any other kind.
- **Customer sync** sends the customer as an account (name, email, mobile). The connector keeps no address book;
  each order carries its own delivery address.
- **Payments** go through payments.lk, run by the ERP's connector (see "payments.lk" above). There is no stand-in payment on this path.

Tests: `test/storefront.test.ts` (a fake connector that checks our envelopes and signs its replies) and
`test/storefront-live.test.ts` (a real local ERPNext; skipped unless `STOREFRONT_LIVE_KEYS` and `STOREFRONT_LIVE_API`
name the local key and credential files).

## Push queue (off by default)

The pull above is the default and stays the fallback. The push queue is an extra: the sync worker
(`COMMERCE_ROLE=sync`) also takes the ERP's changes from an AWS SQS FIFO queue (one queue per shop, kept in order) as
they happen, so a change reaches the shop in seconds rather than at the next pull. It works as Dose's does
(`storefront/push-queue.ts`, `seal.ts`, `push-hmac.ts`, `sqs.ts`).

**Switch.** `erp.push.enabled` in `site.config.json` (default `false`). Off: the worker makes no queue call at all.
On: it needs `erp.feedSync.enabled` too, and the pull timer keeps running beside it. The keys are read in the sync
worker only, never in the web app.

**What a message is.** The connector packs its signed events (ES256 JWS, `typ: surge/event`) into one batch,
`{"batch_id", "events": [...]}`, SEALS the batch, then signs the sealed text with the push key:

- **Sealing** (JWE: ECDH-ES key agreement + AES-256-GCM) means only the holder of the seal key's private half can read
  the batch. The ERP site holds only the public half (scope `platform-seal`), so it can seal and never open. A queue
  keeps messages at rest, readable by anything with queue access; the batch carries prices, item codes and stock.
- **The push HMAC** (a keyed SHA-256 checksum with a secret both sides hold) is over
  `v1 \n <timestamp> \n <merchant> \n QUEUE \n /queue/v1/<merchant>/<schema> \n <sha256 of the sealed body>`, sent in
  the message attributes `schema`, `X-Surge-Merchant`, `X-Surge-Key-Id`, `X-Surge-Timestamp`, `X-Surge-Signature`.

**What the worker checks, in order.** Schema and merchant, then the HMAC (before anything is opened; the timestamp may
be up to 15 days old, as a queue keeps messages 14 days, and never in the future). Then the seal: an unsealed body is
refused while `PUSH_QUEUE_REQUIRE_SEALED` is on (the default); a sealed one opens with the key its own `kid` names.
Then every event's signature, with the site's connector public key from `ERP_STOREFRONT_KEYS`, and its merchant and
site. Any failure refuses the whole message: it is left on the queue (SQS moves it to the dead-letter queue after the
queue's receive limit) and logged by message id and reason only.

**How it is applied.** Under the feed store's lock, so the push and the pull never run together. Events are the feed's
own rows, so they go through the same `opsFor` and `applyPage` as a pull. A seq at or below the cursor is a duplicate
and changes nothing. A gap (the first new seq is past cursor + 1) runs the normal pull first, which fills it from
`feed_changes`; then the run from cursor + 1 is applied. A change the push cannot apply on its own (content not
`full`, or a kind only the sweeps carry, such as a price) also runs the pull. The SQS message is deleted only after the
store has committed. A message the worker could not get the lock for within 10 seconds is left for the queue to offer
again.

**SQS without an AWS package.** `sqs.ts` calls `ReceiveMessage` and `DeleteMessage` in SQS's JSON protocol over
`fetch`, signed with AWS Signature Version 4, from an access key pair. No role assumption (STS): give the worker an
IAM user that can only receive from and delete on this shop's queue.

**Environment (sync service only; see `.env.example`).**

| Variable | |
|---|---|
| `PUSH_QUEUE_URL` | the shop's FIFO queue URL |
| `PUSH_QUEUE_REGION` | its AWS region, e.g. `ap-southeast-1` |
| `PUSH_QUEUE_ACCESS_KEY_ID`, `PUSH_QUEUE_SECRET_ACCESS_KEY` | secret: the IAM user's key pair. `PUSH_QUEUE_SESSION_TOKEN` optional |
| `PUSH_QUEUE_REQUIRE_SEALED` | `1` (default): refuse an unsealed body. `0` only while a sender cannot seal yet |
| `PUSH_HMAC_KEYS` | secret: `{"merchant", "keys": [{"id", "secret_b64u", "created_at", "retired_at"}]}` |
| `ERP_SEAL_KEYS` | secret: `{kid: {merchant, scope: "platform-seal", alg: "ECDH-ES", publicJwk, privateJwk}}` |
| `PUSH_HMAC_KEYS_G<n>`, `ERP_SEAL_KEYS_G<n>` | rotation slots, same shape: the old key stays in a slot while messages made with it may still be queued |

**The key tool.** `node scripts/queue-keys.mjs --merchant <id> --out <folder outside the repo> [--handover <file>]`
makes both keys into files (mode 0600 where the OS allows) and refuses a folder inside the repo. It prints only the
seal key's PUBLIC half and the ERP team's install step. The push key is a shared secret and is never printed: with
`--handover <Surge's handover public JWK>` it is sealed to that key (`push-key.sealed.txt`, the same format Dose's
`handover-key.mjs open` reads); without, the tool names the file that must go to the ERP team by a secure channel.

**What the ERP side does.** Install the seal public key (`bench --site <site> execute
storefront_connector.keys.install --kwargs '{"blob": {"<kid>": {"merchant", "scope": "platform-seal", "publicJwk"}}}'`),
set the push key entry as site config `storefront_push_hmac_key`, and turn the connector's queue sending on
(`storefront_push_enabled`, `storefront_outbox_backend: sqs`, `storefront_sqs_queue_url`, `storefront_sqs_region`,
and its own sender role). Surge makes the queue and its dead-letter queue.

Tests: `test/storefront-push.test.ts` (generated keys, a fake SQS behind `fetch`, Dose's sealed vectors from the
connector, AWS's published SigV4 example) and `test/queue-keys.test.ts`.
