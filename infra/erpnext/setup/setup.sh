#!/usr/bin/env bash
# The local test ERPNext, from nothing to ready. Every step checks first, so it is safe to run on every `up`.
# Runs in a one-off container of the ERPNext image (compose service `setup`). Secrets arrive as environment variables
# and are never echoed.
set -euo pipefail
SITE="${ERP_SITE_NAME:?}"
cd /home/frappe/frappe-bench
say() { echo "[erp-setup] $*"; }

# 1. The site with ERPNext. A site name ending in .localhost is what allows the pretend payment (payments.py).
if [ ! -f "sites/$SITE/site_config.json" ]; then
  say "creating $SITE with ERPNext (several minutes the first time)"
  bench new-site "$SITE" --mariadb-user-host-login-scope='%' \
    --db-root-password "$ERP_DB_ROOT_PASSWORD" \
    --admin-password "$ERP_ADMIN_PASSWORD" \
    --install-app erpnext --set-default
else
  say "$SITE already exists"
fi

# 2. Our connector app. Installed once; migrated again whenever its code changes (its doctypes may have changed).
fingerprint="$(cd apps/surge_site_connector && find surge_site_connector -type f \( -name '*.py' -o -name '*.json' -o -name '*.txt' \) -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -c1-16)"
mark="sites/$SITE/.surge-connector.sha"
if ! bench --site "$SITE" list-apps | grep -q surge_site_connector; then
  say "installing surge_site_connector"
  bench --site "$SITE" install-app surge_site_connector
  echo "$fingerprint" > "$mark"
elif [ "$fingerprint" != "$(cat "$mark" 2>/dev/null || true)" ]; then
  say "connector code changed: bench migrate"
  bench --site "$SITE" migrate
  echo "$fingerprint" > "$mark"
else
  say "connector installed and current"
fi

# 3. Connector settings: public values only (the site's PUBLIC keys; the private halves never come here).
keys_json="$(printf '%s' "$ERP_PUBLIC_KEYS_B64" | base64 -d)"
bench --site "$SITE" set-config surge_site_merchant "$ERP_MERCHANT"
bench --site "$SITE" set-config -p surge_site_keys "$keys_json"
bench --site "$SITE" set-config surge_site_channel "$ERP_CHANNEL"
bench --site "$SITE" set-config surge_site_public_origin "$ERP_PUBLIC_ORIGIN"
# Pretend payments: only honoured on a *.localhost site (payments.py checks both).
bench --site "$SITE" set-config -p surge_site_payment_standin 1

# 4. Test data, company, API user (seed.py; safe to repeat).
bench --site "$SITE" execute "__import__('runpy').run_path('/surge-setup/seed.py', run_name='__seed__') and None"
bench --site "$SITE" clear-cache
say "done"
