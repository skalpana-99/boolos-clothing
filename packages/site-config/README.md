# packages/site-config

Every site has one settings file: `site.config.json` at the repo root. This package defines its rules and loads it. The website reads it once when the server starts.

The file holds facts about the shop (name, currency, look). It never holds secret values.

## Check the file

```
pnpm site:validate
```

(Run from the repo root.) It prints `OK: ...` or lists every problem it found, and exits with an error. To check another file: `node packages/site-config/bin/site-config.mjs validate <file>`.

The loader also scans every value for things that look like secrets (PEM keys, JWTs, tokens like `sk_...` or `ghp_...`, long random strings of 32+ characters). If it finds one, validation fails.

## Fields (`src/schema.ts`)

Unknown fields are refused (the schema is strict).

| Field | Meaning |
|---|---|
| `id` | Site id. Lower-case letters, digits and dashes, 3 to 40 characters. |
| `displayName` | The shop's name (up to 100 characters). |
| `status` | `draft`, `active`, `paused` or `archived`. Default `draft`. |
| `foundationVersion` | Which template version the site was made from, like `0.1.0`. See `CHANGELOG.md`. |
| `template` | Template name. Default `standard`. |
| `locale.country` | Two-letter country code, like `LK`. |
| `locale.currency` | Three-letter currency code, like `LKR`. |
| `locale.language` | Like `en` or `en-GB`. Default `en`. |
| `locale.timeZone` | Like `Asia/Colombo`. |
| `locale.moneyFormat` | How prices are written. Must contain `{{amount}}`, for example `Rs {{amount}}`. |
| `look.brandKit` | Folder name under `packages/ui/brands/`. Default `plain`. |
| `contact.supportEmail` | Support email, or `null`. |
| `contact.supportPhone` | Support phone (up to 30 characters), or `null`. |
| `commerce.guestCheckout` | Must be `true`. |
| `commerce.signIn` | `none` (guest only), `email-code` (a 6-digit code by email) or `password` (accounts: sign in with email or mobile and a password; reset link by email). |
| `commerce.payLater` | Cash on delivery or bank deposit. Must be `false` until the ERP side confirms support. |
| `commerce.fulfilment` | A list of `delivery` and/or `pickup`. At least one. |
| `commerce.orderPrefix` | 2 to 5 capital letters. Orders look like `TST-10001`. |
| `erp` | `null`, or `{ merchant, channel }`: the merchant id on the ERP and the sales channel. |
| `environments` | Settings per environment: `demo`, `staging`, `live`. Each has `preset`, `webOrigin` and `adapter`. |
| `secrets` | The NAMES of the secrets the site needs, like `SESSION_SECRET`. Never values. |

Each environment entry:
- `preset`: which preset it started from (`demo`, `staging` or `live`).
- `webOrigin`: the public web address, or an empty string until a domain is attached.
- `adapter`: `mock` or `connector`.

## Rules the check enforces

- No secret values in the file. Secrets are listed by name (capital letters, digits and underscores).
- The `live` environment cannot use the `mock` adapter.
- An environment that uses the `connector` adapter needs `erp` filled in.
- Each environment must use its own preset: `demo` uses the `demo` preset, and so on.
- `commerce.payLater` can only be `false` for now.
- Money format must contain `{{amount}}`.

## Helpers other code can import

- `loadSiteConfig(file)` and `parseSiteConfig(object)`: read and check. Errors list every problem together.
- `formatMoney(minor, format)`: turns minor units into text, for example `formatMoney(440000, 'Rs {{amount}}')` gives `Rs 4,400.00`. It throws if the amount is not a whole number.
- `secretShapedValues(value)`: finds values that look like secrets.

Tests: `pnpm test` in this folder.
