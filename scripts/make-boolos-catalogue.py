import json, uuid, re, os

NS = uuid.uuid5(uuid.NAMESPACE_URL, "https://boolos.lk/sample")

# Read P from site/index.html
html = open("/Users/kmbandara/Projects/boolos local/site/index.html", encoding="utf-8").read()
# Extract P array text
start = html.find("const P = [")
end = html.find("];\nconst CATS =")
js_code = html[start + len("const P = "):end + 1]

# In JS code, convert keys to quoted keys or use python literal after cleaning
# Alternatively, write the 13 products explicitly since there are only 13 products:

RAW_PRODUCTS = [
  { "slug": "loyalty-t", "name": "Boolos Loyalty T", "price": 1700, "was": 2000, "cat": "T-shirts", "for": ["Women", "Men"], "isNew": True, "rank": 1, "added": 4,
    "colors": [
      { "name": "Olive Green", "hex": "#9fb3a3", "imgs": ["1000443551", "1000443543"], "stock": { "xs": 6, "s": 14, "m": 9, "xl": 2 } },
      { "name": "Navy Blue", "hex": "#1f2747", "imgs": ["1000443542", "1000443546", "1000443547"], "stock": { "xs": 4, "s": 10, "m": 7, "xl": 0 } } ],
    "sizes": ["xs", "s", "m", "xl"],
    "desc": "Our everyday oversized tee in heavyweight cotton with a small Boolos chest logo. The one you'll keep reaching for.",
    "fit": "Relaxed, dropped-shoulder fit. Take your usual size for an oversized look, or size down for a closer fit." },
  { "slug": "two-tone-cami", "name": "Two Tone Boolos Cami", "price": 3500, "cat": "Tops", "for": ["Women"], "isNew": True, "rank": 2, "added": 3,
    "colors": [{ "name": "Black / Grey", "hex": "#121014", "imgs": ["1000693344", "1000693343", "1000693340", "1000693341", "1000693342"], "stock": { "xs": 2, "s": 3, "m": 0 } }],
    "sizes": ["xs", "s", "m"],
    "desc": "A layered-look cami with a contrast grey under-layer and doubled straps. Soft stretch rib that holds its shape.",
    "fit": "Close, cropped fit that sits at the waist. True to size." },
  { "slug": "boyfriend-pants", "name": "The Boyfriend Pants", "price": 3400, "was": 4000, "cat": "Bottoms", "for": ["Women", "Men"], "isNew": True, "rank": 3, "added": 2,
    "colors": [{ "name": "Black", "hex": "#121014", "imgs": ["1000790871", "1000790870"], "stock": { "xs": 5, "s": 11, "m": 8, "l": 3 } }],
    "sizes": ["xs", "s", "m", "l"],
    "desc": "Wide-leg drawstring pants in a brushed fleece. Low on the hip, easy everywhere.",
    "fit": "Relaxed wide leg with a drawstring waist. Take your usual size." },
  { "slug": "t-shape-tank-top", "name": "T Shape Tank Top", "price": 3000, "cat": "Tops", "for": ["Women"], "isNew": False, "rank": 4, "added": 1,
    "colors": [{ "name": "Black", "hex": "#121014", "imgs": ["1000693300", "1000693301"], "stock": { "xs": 0, "s": 0, "m": 0 } }],
    "sizes": ["xs", "s", "m"],
    "desc": "A scoop-neck racer tank with a contrast grey trim and a T-shaped back. Made to move from training to weekend.",
    "fit": "Fitted through the body. True to size." },
  { "slug": "insulated-bottle", "name": "Insulated Steel Bottle 750 ml", "price": 3900, "cat": "Accessories", "for": ["Women", "Men"], "isNew": True, "rank": 5, "added": 5,
    "colors": [
      { "name": "Forest Green", "hex": "#3f6b45", "imgs": ["fit-bottle-green"], "stock": { "os": 16 } },
      { "name": "White", "hex": "#f6f4f0", "imgs": ["fit-bottle-white"], "stock": { "os": 9 } } ],
    "sizes": ["os"],
    "desc": "Double-wall stainless steel that keeps water cold for 24 hours. Matte, sweat-free finish and a leak-proof cap.",
    "fit": "One size. Holds 750 ml." },
  { "slug": "protein-shaker", "name": "Protein Shaker 600 ml", "price": 2400, "was": 2900, "cat": "Accessories", "for": ["Women", "Men"], "isNew": True, "rank": 6, "added": 5,
    "colors": [{ "name": "Blush", "hex": "#d9a48c", "imgs": ["fit-shaker"], "stock": { "os": 20 } }],
    "sizes": ["os"],
    "desc": "A BPA-free shaker with a snap-shut flip lid and printed ml and oz markings. Mixes smooth, rinses clean.",
    "fit": "One size. Holds 600 ml." },
  { "slug": "wrist-wraps", "name": "Lifting Wrist Wraps", "price": 3200, "cat": "Accessories", "for": ["Women", "Men"], "isNew": True, "rank": 7, "added": 4,
    "colors": [{ "name": "Black", "hex": "#121014", "imgs": ["fit-wraps"], "stock": { "os": 4 } }],
    "sizes": ["os"],
    "desc": "Firm elastic wraps with a thumb loop and hook-and-loop closure, for support on heavy presses and pulls. Sold as a pair.",
    "fit": "One size. 45 cm long." },
  { "slug": "training-socks", "name": "Cushioned Training Socks", "price": 1500, "cat": "Accessories", "for": ["Women", "Men"], "isNew": False, "rank": 8, "added": 2,
    "colors": [{ "name": "Oat", "hex": "#d8cdb6", "imgs": ["fit-socks"], "stock": { "s": 10, "m": 14, "l": 6 } }],
    "sizes": ["s", "m", "l"],
    "desc": "Quarter-length training socks with a cushioned sole, mesh venting over the foot and arch support.",
    "fit": "S fits UK 3 to 5, M fits UK 6 to 8, L fits UK 9 to 11." },
  { "slug": "yoga-mat", "name": "Grip Yoga Mat 6 mm", "price": 7500, "cat": "Accessories", "for": ["Women", "Men"], "isNew": True, "rank": 9, "added": 4,
    "colors": [
      { "name": "Olive Green", "hex": "#5b6b2f", "imgs": ["fit-mat", "fit-mat-2"], "stock": { "os": 8 } },
      { "name": "Clay", "hex": "#c9675e", "imgs": ["fit-mat", "fit-mat-2"], "stock": { "os": 5 } } ],
    "sizes": ["os"],
    "desc": "A dense 6 mm mat with a non-slip surface on both sides. Comes with a carry strap.",
    "fit": "One size. 183 x 61 cm." },
  { "slug": "foam-roller", "name": "Textured Foam Roller", "price": 4500, "cat": "Accessories", "for": ["Women", "Men"], "isNew": False, "rank": 10, "added": 1,
    "colors": [{ "name": "Black", "hex": "#121014", "imgs": ["fit-roller"], "stock": { "os": 11 } }],
    "sizes": ["os"],
    "desc": "A firm foam roller with a ridged surface for warm-ups and recovery, built around a hollow core that won't flatten.",
    "fit": "One size. 33 x 14 cm." },
  { "slug": "recovery-slides", "name": "Recovery Slides", "price": 4900, "cat": "Accessories", "for": ["Women", "Men"], "isNew": True, "rank": 11, "added": 5,
    "colors": [{ "name": "White / Orange", "hex": "#f3efe6", "imgs": ["fit-slides-recovery"], "stock": { "6": 3, "7": 6, "8": 8, "9": 5, "10": 2 } }],
    "sizes": ["6", "7", "8", "9", "10"],
    "desc": "Thick, cushioned foam slides with a contoured footbed, made for after training and easy days.",
    "fit": "UK sizes. If you're between sizes, size up." },
  { "slug": "classic-slides", "name": "Everyday Slides", "price": 3500, "cat": "Accessories", "for": ["Women", "Men"], "isNew": False, "rank": 12, "added": 2,
    "colors": [{ "name": "Black", "hex": "#121014", "imgs": ["fit-slides-classic"], "stock": { "6": 4, "7": 7, "8": 9, "9": 6, "10": 3 } }],
    "sizes": ["6", "7", "8", "9", "10"],
    "desc": "Simple slides with a padded strap and a soft, grippy sole. Gym bag, pool deck, corner shop.",
    "fit": "UK sizes. True to size." },
  { "slug": "gym-towels", "name": "Gym Towel Set (3 pack)", "price": 2800, "cat": "Accessories", "for": ["Women", "Men"], "isNew": False, "rank": 13, "added": 1,
    "colors": [{ "name": "White", "hex": "#f6f4f0", "imgs": ["fit-towels"], "stock": { "os": 0 } }],
    "sizes": ["os"],
    "desc": "Soft, quick-drying cotton towels sized to sit over a bench or your shoulder.",
    "fit": "One size. 30 x 80 cm each." }
]

def band(stock):
    return "out" if stock <= 0 else "low" if stock <= 6 else "in_stock"

products_out = []
content_out = {}
all_uids = []

cat_to_handle = {
    "T-shirts": "t-shirts",
    "Tops": "tops",
    "Bottoms": "bottoms",
    "Accessories": "accessories"
}

collections_map = {
    "all": {"handle": "all", "title": "All products", "description": "Every piece from Drop 01.", "productUids": []},
    "tops": {"handle": "tops", "title": "Tops", "description": "Camis and tanks in stretch rib.", "productUids": []},
    "t-shirts": {"handle": "t-shirts", "title": "T-shirts", "description": "Heavyweight cotton, oversized cut.", "productUids": []},
    "bottoms": {"handle": "bottoms", "title": "Bottoms", "description": "Wide-leg pants for every day.", "productUids": []},
    "accessories": {"handle": "accessories", "title": "Accessories", "description": "Bottles, wraps, mats and slides for training days.", "productUids": []},
    "women": {"handle": "women", "title": "Women", "description": "Layers, rib and wide legs.", "productUids": []},
    "men": {"handle": "men", "title": "Men", "description": "Oversized tees and relaxed fits.", "productUids": []},
    "sale": {"handle": "sale", "title": "Sale", "description": "Launch prices on selected styles.", "productUids": []}
}

for p in RAW_PRODUCTS:
    p_uid = str(uuid.uuid5(NS, p["slug"]))
    all_uids.append(p_uid)
    
    images = []
    for c in p["colors"]:
        for img_id in c["imgs"]:
            images.append({
                "url": f"/img/{img_id}.jpg",
                "alt": f"{p['name']} in {c['name']}"
            })
            
    cols = ["all"]
    cat_h = cat_to_handle.get(p["cat"])
    if cat_h:
        cols.append(cat_h)
    for g in p["for"]:
        cols.append(g.lower())
    if p.get("was"):
        cols.append("sale")
        
    for ch in cols:
        if ch in collections_map:
            collections_map[ch]["productUids"].append(p_uid)

    options = [
        {"name": "Colour", "values": [{"value": c["name"], "swatch": c["hex"]} for c in p["colors"]]},
        {"name": "Size", "values": [{"value": s.upper() if s != "os" else "One size"} for s in p["sizes"]]}
    ]

    variants = []
    total_stock = 0
    for c in p["colors"]:
        for s in p["sizes"]:
            size_label = s.upper() if s != "os" else "One size"
            stk = c["stock"].get(s, 0)
            total_stock += stk
            v_sku = f"{p['slug']}-{c['name'].lower().replace(' ', '-')}-{s}"
            v_uid = str(uuid.uuid5(NS, v_sku))
            variants.append({
                "uid": v_uid,
                "sku": v_sku,
                "options": {
                    "Colour": c["name"],
                    "Size": size_label
                },
                "packSize": 1,
                "priceMinor": p["price"] * 100,
                "compareAtMinor": p["was"] * 100 if p.get("was") else None,
                "availability": band(stk),
                "purchasable": stk > 0,
                "sellableQty": stk
            })

    prod_obj = {
        "uid": p_uid,
        "handle": p["slug"],
        "title": p["name"],
        "summary": p["desc"],
        "vendor": "Boolos",
        "productType": p["cat"].lower(),
        "priceMinor": p["price"] * 100,
        "compareAtMinor": p["was"] * 100 if p.get("was") else None,
        "currency": "LKR",
        "availability": band(total_stock),
        "purchasable": total_stock > 0,
        "sellableQty": total_stock,
        "images": images,
        "collections": cols,
        "listedAt": "2026-11-01",
        "tags": [g.lower() for g in p["for"]] + ([p["cat"].lower()]),
        "options": options,
        "variants": variants
    }
    products_out.append(prod_obj)
    
    content_out[p["slug"]] = {
        "fabric": "Heavyweight cotton / premium stretch rib / stainless steel",
        "fit": p["fit"],
        "images": images
    }

output_catalogue = {
    "note": "Sample catalogue for Boolos Store. Used by the mock adapter (MOCK_CATALOGUE).",
    "products": products_out,
    "collections": list(collections_map.values()),
    "deliveryOptions": [
        {
            "id": "delivery-island",
            "kind": "delivery",
            "label": "Island-wide delivery",
            "feeMinor": 45000,
            "etaDays": 3,
            "areas": []
        },
        {
            "id": "delivery-free",
            "kind": "delivery",
            "label": "Free island-wide delivery (orders over Rs 10,000)",
            "feeMinor": 0,
            "etaDays": 3,
            "areas": []
        }
    ],
    "deals": []
}

with open("/Users/kmbandara/Projects/boolos-store/sample-data/catalogue.json", "w", encoding="utf-8") as f:
    json.dump(output_catalogue, f, indent=2)

with open("/Users/kmbandara/Projects/boolos-store/sample-data/product-content.json", "w", encoding="utf-8") as f:
    json.dump(content_out, f, indent=2)

print(f"Generated {len(products_out)} Boolos products into catalogue.json and product-content.json")

