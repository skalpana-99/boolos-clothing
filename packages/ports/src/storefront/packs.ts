import type { Deal } from '../contract.ts';

/*
 * The ERP's Pack Offers ("any 3 for LKR 1,500"; connector channel.pack_payload, feed rows of kind `pack`) as the shop's
 * multi-buy deals, and a basket's units grouped into pack instances for quote_cart and place_order. Pure.
 *
 * Name and days (connector PR #135, DL-464): `display_name`, and the days staff typed as `on_sale_from` /
 * `on_sale_until` (whole days on the site's calendar, the last one included). Connector 0.3.0 sends none of the three:
 * the deal is then named after its size and has no end date, as before.
 *
 * Connector 0.3.0 refuses a pack that holds a product sold in sizes (variants.py `variant_in_pack`), so only products
 * without sizes join a pack deal here.
 */

type Wire = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.slice(0, 10)) ? v.slice(0, 10) : null);
const money = (minor: number, currency: string) => `${currency} ${(minor / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/** A Pack Offer as a shop deal, or null when it cannot be sold here (disabled, under 2, or no eligible product). */
export function packDeal(p: Wire, sellable: Set<string>): Deal | null {
  const size = Number(p.size);
  const priceMinor = Number(p.pack_price_minor);
  if (p.enabled === false || !p.pack_uid || !Number.isInteger(size) || size < 2 || !Number.isFinite(priceMinor) || priceMinor < 0) return null;
  const productUids = [...new Set(((p.eligible ?? []) as Wire[]).map((e) => String(e.storefront_uid ?? '')).filter((u) => sellable.has(u)))];
  if (!productUids.length) return null;
  const name = typeof p.display_name === 'string' && p.display_name.trim() ? p.display_name.trim() : `Any ${size}`;
  return {
    id: `pack-${p.pack_uid}`,
    kind: 'bundle',
    title: name,
    headline: `Buy ${size} for ${money(priceMinor, String(p.currency ?? ''))}`,
    description: `Any ${size} of these for ${money(priceMinor, String(p.currency ?? ''))}.`,
    quantity: size,
    priceMinor,
    productUids,
    validFrom: day(p.on_sale_from),
    validTo: day(p.on_sale_until),
  };
}

/** Whether a pack is on sale on `today` (YYYY-MM-DD, the shop's calendar). An empty bound does not bind. */
export const packOnSale = (p: Wire, today: string) => {
  const from = day(p.on_sale_from);
  const until = day(p.on_sale_until);
  return (!from || from <= today) && (!until || until >= today);
};

export interface PackLineIn {
  /** The listing uid (products in packs have no sizes). */
  uid: string;
  qty: number;
  unitMinor: number;
}

/** One wire line: a basket line, or the part of it inside one pack instance. */
export interface PackedLine {
  /** Index of the basket line it came from. */
  from: number;
  qty: number;
  pack?: { uid: string; instance: number };
}

/**
 * The basket's units grouped into pack instances by the shop's deal rule (core/deals.ts applyDeals): packs in list
 * order, a unit in at most one pack, units taken highest price first in groups of the pack's size. A group also keeps
 * the offer's own limits (one of each product unless duplicates are allowed, at most `max_per_item` of one), which the
 * connector checks. Units left over stay on their own line at full price.
 */
export function packLines(lines: PackLineIn[], packs: Wire[]): PackedLine[] {
  const left = lines.map((l) => l.qty);
  const inPack: { i: number; uid: string; instance: number; qty: number }[] = [];
  let instance = 0;
  for (const p of packs) {
    const size = Number(p.size);
    const members = new Set(((p.eligible ?? []) as Wire[]).map((e) => String(e.storefront_uid)));
    const cap = p.duplicates_allowed ? Number(p.max_per_item) || Infinity : 1;
    const order = lines.map((l, i) => ({ l, i })).filter(({ l }) => members.has(l.uid)).sort((a, b) => b.l.unitMinor - a.l.unitMinor);
    for (;;) {
      const take = new Map<number, number>();
      let n = 0;
      for (const { i } of order) {
        while (n < size && left[i] - (take.get(i) ?? 0) > 0 && (take.get(i) ?? 0) < cap) {
          take.set(i, (take.get(i) ?? 0) + 1);
          n++;
        }
      }
      if (n < size) break;
      instance++;
      for (const [i, q] of take) {
        left[i] -= q;
        inPack.push({ i, uid: String(p.pack_uid), instance, qty: q });
      }
    }
  }
  const out: PackedLine[] = [];
  lines.forEach((_, i) => {
    if (left[i] > 0) out.push({ from: i, qty: left[i] });
    for (const g of inPack) if (g.i === i) out.push({ from: i, qty: g.qty, pack: { uid: g.uid, instance: g.instance } });
  });
  return out;
}
