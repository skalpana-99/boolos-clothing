# Local ERPNext for the connector: plan

Approved by DC on 29 Oct 2026 (downloads B2). The goal: build and test `FrappeErp` (the part of our connector that reads and
writes real ERPNext data) on this PC. It is a test ERP only. It never holds real data and never leaves this PC.

## What runs (`infra/erpnext/compose.yaml`, project `surge-erp`)

| Service | Image (pinned by digest) | Why |
|---|---|---|
| `db` | `mariadb:11.8.9` | ERPNext's database. No host port. |
| `cache` | `valkey/valkey:8.1.10-alpine` | ERPNext's cache and queue. Also holds the connector's used nonces. Password required. No host port. |
| `configure` | `frappe/erpnext:v16.34.2` | One-off: points the bench at `db` and `cache`. |
| `setup` | same | One-off, safe to repeat: makes the site, installs ERPNext and our app, the API user, keys and test data. |
| `backend`, `websocket`, `frontend` | same | ERPNext itself. Only `frontend` has a port: **127.0.0.1:8090**. |

Not run, because the connector does not need them yet: the scheduler and the background workers.

## Security, kept to what matters

- Every port on 127.0.0.1. Only the frontend has one.
- Passwords (`ERP_DB_ROOT_PASSWORD`, `ERP_ADMIN_PASSWORD`, `ERP_CACHE_PASSWORD`) and the connector's API key and secret
  (`ERP_LOCAL_API_KEY`, `ERP_LOCAL_API_SECRET`) live in the git-ignored `.env`. `make-env.mjs --add-missing` makes them.
- Our app is mounted read-only from `connector/`. It is never copied into an image.
- The API user has only the "Surge Site Connector" role, which has no document permissions. The endpoint refuses any other user.
- The ERP holds only the site's public keys. The private keys stay in the site's `.env`.
- The pretend payment ("stand-in") works only when `surge_site_payment_standin` is set AND the site name ends in
  `.localhost`. A real ERP can never take a pretend payment.

## Hooks left for what is still pending

- **ERP data model (with Lakindu).** Every mapping of shop data to ERPNext is in one file,
  `connector/surge_site_connector/channel_model.py`, marked PROVISIONAL. For now:
  - a product is an Item plus our "Surge Site Listing" record (uid, handle, collections);
  - prices come from the channel's selling Price List;
  - stock is `actual - reserved - buffer` in the channel's warehouse;
  - delivery options come from site config;
  - the delivery fee is a service-item line;
  - an order is a Sales Order, then a Sales Invoice, then a Payment Entry.
  Once the model is agreed, only that file changes.
- **`os_ipg` (PAYable).** `payments.py` picks the payment provider. `os_ipg` is a stub that refuses with
  `gateway_not_configured` until we have read access to it. Locally the stand-in is used.

## How to use it

```
node scripts/make-env.mjs --add-missing
node scripts/erp-local.mjs up        # first run: about 5 to 10 minutes (site, ERPNext install, test data)
node scripts/erp-local.mjs use       # point the website's connector settings in .env at this ERPNext
node scripts/erp-local.mjs use harness   # back to the stand-in harness
node scripts/erp-local.mjs down      # stop (data kept); add --wipe to delete it
```

ERPNext desk: http://erp.localhost:8090 (user `Administrator`, password `ERP_ADMIN_PASSWORD` in `.env`).
