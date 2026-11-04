"""Turn the scraped demo catalogue into the site's sample data.

Writes (into <site>/sample-data/):
  catalogue.json        ERP-side data for the test catalogue: products, options, variants, prices, stock, collections, deals
  product-content.json  CMS-side product text (fabric, fit) until the CMS step
Usage: python -I make_catalogue.py <demo-export/data> <site repo>
"""
import json, os, re, sys, uuid

SRC, SITE = sys.argv[1], sys.argv[2]
NS = uuid.uuid5(uuid.NAMESPACE_URL, "https://comfortoutlet.lk/sample")
products = json.load(open(os.path.join(SRC, "products.json"), encoding="utf-8"))
deals = json.load(open(os.path.join(SRC, "deals.json"), encoding="utf-8"))

def local_image(src):
    m = re.search(r"/photos/(\d+)/", src)
    if m: return f"/images/products/pexels-{m.group(1)}.jpeg"
    return "/images/products/" + src.rsplit("/", 1)[-1]

def band(stock):
    return "out" if stock <= 0 else "low" if stock <= 3 else "in_stock"

PACK = {1: "Single", 3: "3-pack", 5: "5-pack"}
items, content = [], {}
for slug, p in products.items():
    vs = p["variants"]
    colours = p.get("colours") or []
    sizes = list(dict.fromkeys(v["size"] for v in vs))
    packs = sorted(dict.fromkeys(v.get("pack") or 1 for v in vs))
    options = []
    if colours: options.append({"name": "Colour", "values": [{"value": c["name"], "swatch": c["hex"]} for c in colours]})
    if sizes: options.append({"name": "Size", "values": [{"value": s} for s in sizes]})
    if len(packs) > 1: options.append({"name": "Pack", "values": [{"value": PACK.get(n, f"{n}-pack")} for n in packs]})
    variants = []
    for v in vs:
        opt = {}
        if colours: opt["Colour"] = v["colour"]
        if sizes: opt["Size"] = v["size"]
        if len(packs) > 1: opt["Pack"] = PACK.get(v.get("pack") or 1)
        stock = v.get("stock") or 0
        variants.append({
            "uid": str(uuid.uuid5(NS, v["sku"])), "sku": v["sku"], "options": opt,
            "packSize": v.get("pack") or 1,
            "priceMinor": v["price"] * 100,
            "compareAtMinor": v["compareAt"] * 100 if v.get("compareAt") else None,
            "availability": band(stock), "purchasable": stock > 0, "sellableQty": stock,
        })
    cheapest = min(variants, key=lambda x: x["priceMinor"])
    total = sum(v["sellableQty"] for v in variants)
    clearance = bool(p.get("isClearance"))
    collections = ["sale"] if clearance else ["all", p["category"]]
    if slug.endswith("change-pack"): collections.append("change-packs")
    items.append({
        "uid": str(uuid.uuid5(NS, slug)), "handle": slug, "title": p["name"], "summary": p.get("description") or "",
        "vendor": p.get("brand"), "productType": p.get("category"),
        "priceMinor": cheapest["priceMinor"], "compareAtMinor": cheapest["compareAtMinor"], "currency": "LKR",
        "availability": "out" if total == 0 else ("low" if all(v["availability"] != "in_stock" for v in variants) else "in_stock"),
        "purchasable": total > 0, "sellableQty": total,
        "images": [{"url": local_image(i["src"]), "alt": i.get("alt") or p["name"]} for i in (p.get("images") or [])],
        "collections": collections, "listedAt": p.get("addedAt"), "tags": [p["gender"]] if p.get("gender") else [],
        "options": options, "variants": variants,
    })
    content[slug] = {k: p.get(k) for k in ("fabric", "fit") if p.get(k)}
    # Photos are CMS content (the ERP sends none); the mock catalogue keeps a copy so the mock shop looks the same.
    content[slug]["images"] = [{"url": local_image(i["src"]), "alt": i.get("alt") or p["name"]} for i in (p.get("images") or [])]

titles = {"all": "All innerwear", "underwear": "Underwear", "vests": "Vests", "socks": "Socks", "sale": "Sale", "change-packs": "Change Packs"}
collections = []
for h, t in titles.items():
    collections.append({"handle": h, "title": t, "description": "", "productUids": [i["uid"] for i in items if h in i["collections"]]})

deal_out = []
for d in deals.values():
    rule = d.get("rule")
    deal_out.append({"id": d["id"], "kind": "bundle" if rule else "pack", "title": d["title"], "headline": d["headline"],
                     "description": d["description"], "quantity": rule["quantity"] if rule else None,
                     "priceMinor": rule["price"] * 100 if rule else None,
                     "productUids": [str(uuid.uuid5(NS, s)) for s in d.get("productSlugs", [])],
                     "validFrom": d.get("validFrom"), "validTo": d.get("validTo")})

os.makedirs(os.path.join(SITE, "sample-data"), exist_ok=True)
json.dump({"note": "Sample catalogue from the approved design. Used by the mock adapter only (MOCK_CATALOGUE). Live data comes from the ERP.",
           "products": items, "collections": collections,
           "delivery": [{"id": "courier", "kind": "delivery", "label": "Island-wide courier", "feeMinor": 45000, "etaDays": None, "areas": []}],
           "deals": deal_out},
          open(os.path.join(SITE, "sample-data", "catalogue.json"), "w", encoding="utf-8", newline="\n"), indent=1, ensure_ascii=False)
json.dump(content, open(os.path.join(SITE, "sample-data", "product-content.json"), "w", encoding="utf-8", newline="\n"), indent=1, ensure_ascii=False)
missing = [i["url"] for it in items for i in it["images"] if not os.path.exists(os.path.join(SITE, "apps/web/public", i["url"].lstrip("/")))]
print(len(items), "products;", sum(len(i["variants"]) for i in items), "variants;", len(collections), "collections;", len(deal_out), "deals; missing images:", missing[:5])
