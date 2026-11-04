# Shared contract changes made in this shop

Changes to the shared packages (`packages/ports`, `packages/site-config`) made while building this shop. All are
additive or optional, so a shop that doesn't use them keeps working. They go to the template on a branch for review.

## packages/ports

| Change | Where | Tests |
|---|---|---|
| Product options and variants: `Product.options` (name, values with optional swatch), `Product.variants` (own uid, sku, options, packSize, price, compare-at, stock band). Cart lines carry `productUid`, `options`, `vendor`. `addToCart` takes an optional `variant` uid (required when a product has variants). Stock holds, quotes and orders use the variant uid. | contract.ts, core/backend.ts (`sellables()`), core/commerce.ts | variants.test.ts |
| `Product.vendor`, `productType`, `listedAt`, `tags`. | contract.ts | browse.test.ts |
| `browse(query)`: collection, whole-word search, size/colour (in-stock options only), brand, type, tags, price band, reduced only, minimum discount; sort newest/price/discount with sold-out last; facets from the unfiltered list. | core/browse.ts | browse.test.ts |
| Deals: `Deal` (bundle "any N for X" or pack), `getDeals()` (running today), `Catalogue.deals`. Server-side bundle pricing: `Cart.discounts`, `discountMinor`, `totalMinor`, `nudges`; quotes and orders carry the discount. | core/deals.ts | deals.test.ts (every test cart from the approved design) |
| `Order.subtotalMinor`, `discountMinor`, `deliveryMinor`. | contract.ts, core/store.ts | deals.test.ts |
| `QuoteRequest.today` so pricing uses the shop's clock. | core/backend.ts | deals.test.ts |
| Mock adapter takes a site's own sample catalogue (`MOCK_CATALOGUE`). | mock/backend.ts, index.ts | variants.test.ts |
| Password accounts: sign-in method `password` (email or mobile), `register`, `requestPasswordReset`, `resetPassword`; scrypt hashes in the site's store; 5 wrong tries lock 15 minutes; hashed single-use reset tokens (30 minutes); `Customer.name`, `phone`; `normalizeMobile`. Email-code sign-in unchanged. | contract.ts, core/commerce.ts, core/store.ts, core/pg-store.ts | accounts.test.ts |
| `trackOrder({ number, mobile })` for guests (same answer for unknown number and wrong mobile, rate limited) and `getMyOrders()` for signed-in customers; the order page opens for its signed-in owner. Stores: order by number, orders by customer. | contract.ts, core/commerce.ts, core/store.ts, core/pg-store.ts | orders.test.ts |

| Profile and address book: `updateProfile` (email/mobile change needs the current password), `changePassword`, `listAddresses`, `saveAddress`, `deleteAddress`, `setDefaultAddress` (max 10). | contract.ts, core/commerce.ts, core/store.ts, core/pg-store.ts | profile.test.ts |
| DN-15: `register` takes firstName, lastName, confirmPassword and consent {accepted, version}; `verifyEmail`, `resendVerification`; `Customer.emailVerified`; `LIMITS.EMAIL_VERIFY_HOURS` / `EMAIL_VERIFY_SENDS_PER_HOUR`; `MOBILE_SIGN_IN` switch (off); Address `defaultShipping` / `defaultBilling`, `setDefaultAddress(ctx, id, role?)`; contact `billingAddress`; reasons `email_unverified`, `address_missing`; signed-in checkout rules; sync payload `emailVerified` + address roles; order `billTo`. Store table `email_verifications`. Connector: `customer_upsert` gains `email_verified`, `is_default_shipping`, `is_default_billing`; `place_order` gains `bill_to`. | contract.ts, core/commerce.ts, core/store.ts, core/pg-store.ts, core/backend.ts, connector/backend.ts | accounts.test.ts, verify.test.ts, profile.test.ts, orders.test.ts, pg-store.test.ts |
| DN-16: every confirmed guest order goes on an account (the email's account when it is confirmed or has no password, or a new one made from the contact; an unconfirmed password account leaves the order a guest order: no password, `createdFrom: 'guest-order'`, mobile left empty when taken); a setup link email after the confirmation. `setupAccount` (token, password, confirmPassword, consent); `Order.accountSetupPending`; `LIMITS.ACCOUNT_SETUP_HOURS` (168) / `ACCOUNT_SETUP_SENDS_PER_HOUR` (3); `register` and `requestPasswordReset` send the setup link to a password-less account (same answers). No new reasons (`token_invalid`, `invalid_input`). Store table `account_setups` (`getAccountSetup`, `saveAccountSetup`, `endAccountSetups`); an unconfirmed password account sees no orders; emails sent after the `customers` lock; a capped setup email is retried; a reset confirms its email (`PasswordResetRecord.email`); `OrderRecord.guestAccount`; `CustomerRecord.createdFrom`, `setupSentAt`. | contract.ts, core/commerce.ts, core/store.ts, core/pg-store.ts | guest-accounts.test.ts, pg-store.test.ts |
| Checkout: every shopper gives a billing address (guests too, DC 4 Nov): `quoteCheckout`/`startPayment` refuse `address_missing` (`field: billing`) without `contact.billingAddress`. | core/commerce.ts | verify.test.ts |
| Customer sync to the ERP: optional `ErpBackend.upsertCustomer` (profile + full address book + revision, never login secrets), a `customer_sync` outbox with backoff, `flushCustomerSync()` for the per-site worker. Connector call `customer_upsert` (ERP side to add). | core/backend.ts, core/commerce.ts, connector/backend.ts | profile.test.ts |

## packages/site-config

| Change | Tests |
|---|---|
| `moneyFormat` accepts `{{amount_no_decimals}}` (whole units, rounded). | site-config.test.ts |
| `commerce.signIn` accepts `password`. | site-config.test.ts |

## Still open for the connector

The connector feed and the per-site sync worker must carry: variants with options and swatches, compare-at prices,
stock bands, listing dates, tags, deals, delivery fee and free-delivery amount. The ERP prices deals with its own rules
and re-checks the final price when the order is placed.

The connector must also accept `customer_upsert` (ERP Customer + Addresses, keyed by the site's customer id; a
missing address means it was deleted) and the worker must call `flushCustomerSync()` regularly.
