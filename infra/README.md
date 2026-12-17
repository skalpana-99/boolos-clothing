# infra: the service catalogue and the presets

This folder describes what a Surge Cloud shop can run, and how each kind of environment is set up.
It holds data files only. There is no code here.

## Terms used below

- **Environment**: one running copy of a shop. There are three kinds: `demo`, `staging` and `live`.
- **Service**: one running part of a shop, like the website or the database.
- **Adapter**: how the shop talks to its ERP (the business system with products and orders). `mock` is fake data. `storefront` is the real ERP (the ERP team's storefront_connector).
- **Gateway**: the payment provider. `mock` is fake. `payments-lk-sandbox` is payments.lk's test mode. `payments-lk-live` takes real money.
- **noindex**: a tag that asks Google not to list the pages.

## The service catalogue: `services.json`

Each service has a class, which says when it is needed.

| Service | What it is | Class | Holds data? |
|---|---|---|---|
| `web` | The shop website | must (every environment) | no |
| `cms` | The CMS (Strapi), where staff edit content | must-for-live | yes |
| `db` | Postgres database | must-with-cms | yes |
| `worker` | Background jobs (cache refresh, emails) | optional | no |
| `cache` | Redis, for 2+ web copies that share sessions | optional | no |

- `cms` needs `db`. `worker` needs `db` too.
- "Holds data" matters when you remove a service. See `tools/factory/README.md`.
- `worker` is marked "not built yet". The site generator refuses to put it in a site for now.
- `cms` uploads need object storage on Railway, because its disk is wiped on each redeploy. The catalogue notes this.
- A `search` service was left out on purpose. We add it when a merchant needs it.

### Sandbox-only test tools

The catalogue lists four test tools: `gateway-sim`, `fault-proxy`, `id-sim` and `mailpit`.
They only live in one shared QA sandbox project. They can never be put in a site, in any environment.

## The presets: `presets/demo.json`, `staging.json`, `live.json`

A preset is the starting setup for one kind of environment.

| | demo | staging | live |
|---|---|---|---|
| Services | web, cms, db | web, cms, db | web, cms, db |
| Adapter | mock | storefront | storefront |
| Gateway | mock | payments-lk-sandbox | payments-lk-live |
| Domain pattern | `{site}-demo.{stagingDomain}` | `{site}.{stagingDomain}` | `{customDomain}` |
| noindex | yes | yes | no |
| Who may deploy | any dev | any dev | only after sign-off |

All three start with one copy (replica) of each service. Each preset also has a `version` number.

## Data, not code

The catalogue and the presets are plain JSON. A super admin can change them without touching code.
For example, you can change which services a preset starts with.
Adding a brand new service type also needs a small code change, because the site generator must learn how to run it
(`tools/factory/src/railway-iac.ts`, and the list of service names in `packages/site-config/src/schema.ts`).

## Rules the code enforces anyway

Editing the data cannot break these. The site generator checks them every time it makes a site or changes a service.

- `live` can never use the `mock` adapter.
- `live` must include `cms`.
- Every environment must include `web`.
- Dependencies must be present. For example, `cms` is refused without `db`.
- Sandbox test tools are refused in every environment.
- A service not in the catalogue is refused. So is one marked "not built yet".
