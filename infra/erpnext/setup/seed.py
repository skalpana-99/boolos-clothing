"""Test data for the LOCAL ERPNext (infra/erpnext). Safe to run again: each step checks first.

Run by setup.sh with `bench --site <site> execute` (runpy). Makes:
  - the company (ERPNext's own setup wizard, run in code), LKR, Sri Lanka;
  - the Test Shop's products (same uids, prices and stock as the mock catalogue, so the CMS content matches),
    each an Item + Item Price + stock + a Surge Site Listing;
  - the delivery-fee service item and the delivery options (site config);
  - the connector's API user: ONLY the "Surge Site Connector" role; key and secret from the environment.
Secrets come from the environment (ERP_LOCAL_API_KEY / ERP_LOCAL_API_SECRET) and are never printed.
"""

import datetime
import os

import frappe
from frappe.installer import update_site_config

COMPANY, ABBR, CURRENCY, COUNTRY, TZ = "Test Shop Local", "TSL", "LKR", "Sri Lanka", "Asia/Colombo"
API_USER = "surge-connector@example.com"

# uid, item code, handle, title, summary, price (LKR), stock, collections (the mock catalogue's data)
PRODUCTS = [
    ("0193a000-0000-7000-8000-000000000001", "TS-TOTE", "everyday-tote", "Everyday tote", "Heavy cotton canvas, inside pocket.", 4500, 40, "essentials,gifts"),
    ("0193a000-0000-7000-8000-000000000002", "TS-MUG", "ceramic-mug", "Ceramic mug", "Stoneware, 350 ml, dishwasher safe.", 1800, 120, "essentials,new-in"),
    ("0193a000-0000-7000-8000-000000000003", "TS-NAPKINS", "linen-napkins", "Linen napkins, set of 4", "Washed linen in four colours.", 3200, 3, "new-in,gifts"),
    ("0193a000-0000-7000-8000-000000000004", "TS-NOTEBOOK", "notebook", "Notebook A5", "Dotted pages, lay-flat binding.", 950, 200, "essentials"),
    ("0193a000-0000-7000-8000-000000000005", "TS-CANDLE", "scented-candle", "Scented candle", "Soy wax, 40 hours, cinnamon.", 2750, 25, "gifts,new-in"),
    ("0193a000-0000-7000-8000-000000000006", "TS-TRAY", "wooden-tray", "Wooden serving tray", "Teak, hand finished.", 6800, 0, "gifts"),
]
DELIVERY = [
    {"id": "delivery-colombo", "kind": "delivery", "label": "Delivery in Colombo", "fee_minor": 35000, "eta_days": 1, "areas": ["Colombo"]},
    {"id": "delivery-island", "kind": "delivery", "label": "Island-wide delivery", "fee_minor": 65000, "eta_days": 3, "areas": []},
    {"id": "pickup-main", "kind": "pickup", "label": "Pick up from our store", "fee_minor": 0, "eta_days": 0, "areas": []},
]


def say(msg):
    print(f"[erp-seed] {msg}")


def insert(doc):
    d = frappe.get_doc(doc)
    d.flags.ignore_permissions = True
    d.insert()
    return d


def company():
    if frappe.db.exists("Company", COMPANY):
        return
    from erpnext.setup.setup_wizard.setup_wizard import setup_complete

    year = datetime.date.today().year
    say("running ERPNext's setup (company, chart of accounts, fiscal year)")
    setup_complete(frappe._dict({
        "language": "English", "country": COUNTRY, "currency": CURRENCY, "timezone": TZ,
        "company_name": COMPANY, "company_abbr": ABBR, "chart_of_accounts": "Standard",
        "fy_start_date": f"{year}-01-01", "fy_end_date": f"{year}-12-31",
    }))
    frappe.db.commit()


def settings():
    frappe.db.set_value("Currency", CURRENCY, "enabled", 1)
    if frappe.db.get_value("Price List", "Standard Selling", "currency") != CURRENCY:
        frappe.db.set_value("Price List", "Standard Selling", "currency", CURRENCY)
    ss = frappe.get_single("System Settings")
    want = {"language": ss.language or "en", "time_zone": TZ, "country": COUNTRY, "setup_complete": 1}
    if any(ss.get(k) != v for k, v in want.items()):
        ss.update(want)
        ss.flags.ignore_permissions = True
        ss.save()
    update_site_config("surge_site_company", COMPANY)
    update_site_config("surge_site_warehouse", f"Stores - {ABBR}")
    update_site_config("surge_site_delivery", DELIVERY)
    update_site_config("surge_site_delivery_item", "SURGE-DELIVERY")


def items():
    wh = f"Stores - {ABBR}"
    group = "Products" if frappe.db.exists("Item Group", "Products") else "All Item Groups"
    if not frappe.db.exists("Item", "SURGE-DELIVERY"):
        insert({"doctype": "Item", "item_code": "SURGE-DELIVERY", "item_name": "Delivery", "item_group": "Services" if frappe.db.exists("Item Group", "Services") else group,
                "stock_uom": "Nos", "is_stock_item": 0, "is_sales_item": 1, "include_item_in_manufacturing": 0})
    to_stock = []
    for uid, code, handle, title, summary, price, qty, cols in PRODUCTS:
        if not frappe.db.exists("Item", code):
            insert({"doctype": "Item", "item_code": code, "item_name": title, "description": summary, "item_group": group,
                    "stock_uom": "Nos", "is_stock_item": 1, "is_sales_item": 1, "valuation_rate": round(price * 0.4, 2)})
        # Opening stock once: only for items that have never had any stock movement here.
        if qty and not frappe.db.exists("Stock Ledger Entry", {"item_code": code, "warehouse": wh}):
            to_stock.append({"item_code": code, "warehouse": wh, "qty": qty, "valuation_rate": round(price * 0.4, 2)})
        if not frappe.db.exists("Item Price", {"item_code": code, "price_list": "Standard Selling"}):
            insert({"doctype": "Item Price", "item_code": code, "price_list": "Standard Selling", "price_list_rate": price, "currency": CURRENCY})
        if not frappe.db.exists("Surge Site Listing", uid):
            insert({"doctype": "Surge Site Listing", "uid": uid, "item": code, "handle": handle, "collections": cols, "published": 1})
    if to_stock:
        say(f"opening stock for {len(to_stock)} item(s)")
        sr = frappe.get_doc({"doctype": "Stock Reconciliation", "company": COMPANY, "purpose": "Opening Stock",
                             "expense_account": f"Temporary Opening - {ABBR}", "items": to_stock})
        sr.flags.ignore_permissions = True
        sr.insert()
        sr.submit()


def api_user():
    key, secret = os.environ["ERP_LOCAL_API_KEY"], os.environ["ERP_LOCAL_API_SECRET"]
    role = "Surge Site Connector"
    if not frappe.db.exists("User", API_USER):
        u = frappe.get_doc({"doctype": "User", "email": API_USER, "first_name": "Surge Site Connector", "send_welcome_email": 0,
                            "user_type": "Website User", "roles": [{"role": role}]})
        u.flags.ignore_permissions = True
        u.insert()
    u = frappe.get_doc("User", API_USER)
    # Least privilege: only the connector role, whatever was added by hand.
    extra = [r.role for r in u.roles if r.role != role]
    if extra:
        u.remove_roles(*extra)
    if role not in [r.role for r in u.roles]:
        u.add_roles(role)
    if u.api_key != key or u.get_password("api_secret", raise_exception=False) != secret:
        u.api_key = key
        u.api_secret = secret
        u.flags.ignore_permissions = True
        u.save()
        say("connector API user key set")


if __name__ == "__seed__":
    company()
    settings()
    items()
    api_user()
    frappe.db.commit()
    say("done")
