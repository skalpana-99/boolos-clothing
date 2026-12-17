# payments.lk

payments.lk is a Sri Lankan card payment provider and Comfort Outlet's only payment gateway. It is run by the **ERP**,
the way PAYable was: the ERP team's connector (`storefront_connector`, branch `feature/payments-lk-gateway`) holds
payments.lk's keys, makes the checkout, takes payments.lk's notice and asks payments.lk before it books an order. The shop
only sends the shopper to payments.lk's page and asks the ERP what happened. The demo (mock adapter) has a fake
payments.lk page instead.

## How a payment goes

```
shop (commerce) ── payment_initiate ──► ERP ── POST /v1/checkouts ──► payments.lk
shop ◄── {kind: redirect, url} ──────── ERP
shopper ──► payments.lk's page, pays ──► back to the shop's /checkout/return
payments.lk ── signed webhook ─────────► ERP (verified, kept as a Storefront Payment Notice: a claim)
shop ── payment_status ────────────────► ERP ── GET /v1/checkouts/:id ──► payments.lk   (until the answer is final)
shop ◄── paid, verified ─────────────── ERP
shop ── place_order ───────────────────► ERP: paid for exactly this amount? (the kept answer, or payments.lk)
                                              yes → Sales Order + Sales Invoice + Payment Entry; no → refused
```

- **The ERP checks with payments.lk itself:** when the shop asks for the status, and again inside `place_order`.
  A notice from the webhook is only a claim; what payments.lk answers to the ERP's own call is what counts.
- **A final answer is kept.** Once payments.lk says paid or declined (and it matches the attempt), the ERP stores it on
  the Storefront Payment Checkout row and answers from there. Paid is never asked again.
- **A decline is checked again for late money:** 5 min, 15 min, 1 h, 6 h, 24 h and 47 h after it (6 calls), inside the
  48 hours (from the order) the shop watches a declined order. A paid webhook makes the next status read ask payments.lk at once.
- **While a checkout is open,** a "not yet" answer is reused for 10 s and a status read waits at most 5 s for
  payments.lk, so a polling return page asks payments.lk at most every 10 s.
- **payments.lk down (no answer, 429 or 5xx) reads as "pending"**, logged at most every 10 minutes. The shop's own timer
  then gives the basket back when the order expires. **A refused key (other 4xx) is an error**, logged, never "pending".
- **The shop only accepts payments.lk's own https pages** to send the shopper to (`payments.lk` or a subdomain), so a broken or
  tampered ERP answer cannot send a shopper elsewhere.
- **The checkout ends when the order would give its basket back** (the shop sends `expires_at`).
- **Nothing on the shop side holds a payments.lk secret.**

Code: the ERP side is `storefront_connector/payments/payments_lk.py` (plus `Storefront Payment Checkout`, which keeps
which checkout belongs to which payment). The shop side is `packages/ports/src/storefront/backend.ts`
(`initiatePayment`). Tests: `storefront_connector/tests/test_payments_lk.py` and `packages/ports/test/storefront.test.ts`.
Nothing in either calls payments.lk.

## Setting up an ERP site

In the ERP site's `site_config.json` (secrets: never in a file in git):

| Key | Value |
|---|---|
| `storefront_payment_gateway` | `payments_lk` |
| `storefront_payments_lk_secret_key` | `sk_test_...` on a test site, `sk_live_...` live |
| `storefront_payments_lk_webhook_secret` | the signing secret of the webhook endpoint in payments.lk's dashboard |
| `storefront_payments_lk_api_base` | optional; `https://api.payments.lk/v1` by default |

Then `bench migrate` (one new DocType), and in payments.lk's dashboard set the webhook to
`https://<ERP site>/api/method/storefront_connector.payments.payments_lk.webhook`. The Storefront Channel's payment
account and mode of payment decide where the Payment Entry books the money.

## What payments.lk's docs confirm (as Dose read them, 29 Oct)

- One API, `https://api.payments.lk/v1`. The key picks sandbox or live. `Authorization: Bearer <secret key>`.
- Every write carries an `Idempotency-Key`: the same key and body within 24 hours gives the first answer again.
- Amounts are whole cents of LKR (`amountCents`, 1000 to 100000000). No currency field: LKR only.
- `POST /v1/checkouts` answers a checkout with a `url` for the shopper; `GET /v1/checkouts/:id` answers the same object.
- Webhook: `Payments-Signature: t=<unix seconds>,v1=<hex>`, HMAC-SHA256 over `<t>.<raw body>`, at most 300 s old.
  Events may arrive more than once.
- Seen on a sandbox test product page (16 Dec 2026): payments.lk's pages are on the bare `payments.lk` host
  (`https://payments.lk/l/...`). The shop accepts `payments.lk` and its subdomains, so a checkout `url` there passes.

## What is assumed (each fails towards "ask again later", never towards a wrong payment)

- Checkout statuses beyond `open` and `completed`: `expired` is assumed from the `checkout.expired` event.
- A failed card can be retried on the same open checkout, so a failure is final only once the checkout ends.
- An event's `mode` is `test` or `live`. An event of the other mode, or none, is refused.
- The currency may come in lower case; it is read in upper case.

## Release order

The ERP goes first. Until it answers a payments.lk page, the shop refuses every payment (`erp_refused`): no money is
lost, but nobody can check out.

1. The ERP team reviews and releases the connector change (branch `feature/payments-lk-gateway` of
   storefront_connector), installs it on Comfort Outlet's ERP **test** site and runs `bench migrate`.
2. On that site's `site_config.json`: `storefront_payment_gateway` = `payments_lk`, the sandbox secret key and the
   webhook secret (names under "Setting up an ERP site"). In payments.lk's dashboard, point the webhook at the site.
3. Check one sandbox checkout end to end from the ERP (`payment_initiate` answers a `payments.lk` page).
4. Then deploy the shop change to staging and run `scripts/smoke-checkout.mjs` against it.
5. Live repeats 1-4 with the live key, only after a person signs off.

Going back: roll back the shop and the ERP site's `storefront_payment_gateway` together.

## Open questions

1. **The ERP connector change** belongs to the ERP team: it needs their review, a release, and installing on the
   Comfort Outlet ERP site (with `bench migrate`) before the shop can take a payment.
2. **ERP accounts:** the Storefront Channel's payment account and mode of payment must be the bank account payments.lk
   pays into.
3. **Cancel on payments.lk's page:** if cancelling leaves the checkout `open` (not documented), the basket stays locked
   until the checkout ends (at most about 25 minutes). Worth checking in the sandbox.
4. **Shopper details:** payments.lk is sent no name or email, so its page asks for them. Not done until wanted.
5. **Shop wording in the CMS** may still say Payable, Koko or Mintpay (the test-shop seed's FAQ and payment policy do),
   and the checkout's card logos (Visa, Mastercard, American Express) need confirming against what payments.lk takes.
6. **The generated `.railway/railway.ts`** (done by hand, 16 Dec 2026): `PAYMENT_ORIGINS` removed (the shop no longer
   reads it), `ERP_SIGNING_KEYS` replaced by `ERP_STOREFRONT_KEYS`, and `PORTS_ADAPTER` set to `storefront`. The site
   generator (tools/factory) still knows only the PAYable gateway names, so it must learn `payments-lk-sandbox` /
   `payments-lk-live` before the file is regenerated, or these edits are lost.
