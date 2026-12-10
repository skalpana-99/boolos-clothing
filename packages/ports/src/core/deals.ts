import type { CartDiscount, Deal, DealNudge, DealTier } from '../contract.ts';
import type { Sellable } from './backend.ts';

/*
 * Multi-buy deal pricing, supporting both fixed-size bundles ("any 2 for LKR X") and per-unit quantity tiers
 * ("Buy 2 or more, LKR 1,999 each" or Vests 2/3/5 tiers):
 *   - Deals are taken in list order. A deal's units are the basket units whose product is in deal.productUids, whose
 *     variant holds a single item (packSize 1), and that no earlier deal has already grouped: a unit joins at most one
 *     deal, so overlapping deals never count it twice. Packs and Refresh Packs never join a bundle.
 *   - Quantities count as separate units (qty 2 of one vest is 2 units).
 *   - When `deal.tiers` is present, the highest tier with `tier.quantity <= units.length` sets the per-unit deal
 *     price for ALL eligible units, and if a higher tier exists a nudge is emitted toward the next tier.
 *   - Otherwise (fixed-size bundle), units are sorted by unit price, highest first, and taken in groups of `quantity`.
 *     Each full group costs `priceMinor`; leftover units pay full price and trigger a nudge.
 *   - Discount = full price of the grouped units - the bundle prices. `pack` deals need nothing here.
 *
 * This runs on the server only. The site shows the result; the browser never works out a price.
 */

/** One basket line as deal pricing needs it. */
export interface DealLine {
  uid: string;
  productUid: string;
  /** Units in the variant; 1 for single items and products without variants. */
  packSize: number;
  unitMinor: number;
  qty: number;
}

export interface DealResult {
  discounts: CartDiscount[];
  discountMinor: number;
  nudges: DealNudge[];
}

/** Deals running on `today` (YYYY-MM-DD). */
export function activeDeals(deals: Deal[] | undefined, today: string): Deal[] {
  return (deals ?? []).filter((d) => (!d.validFrom || d.validFrom <= today) && (!d.validTo || d.validTo >= today));
}

/** Basket lines ({uid, qty}) joined with the catalogue, for applyDeals. Unknown uids are skipped. */
export function dealLines(lines: { uid: string; qty: number }[], byUid: Map<string, Sellable>): DealLine[] {
  return lines.flatMap((l) => {
    const s = byUid.get(l.uid);
    if (!s) return [];
    return [{ uid: l.uid, productUid: s.product.uid, packSize: s.variant?.packSize ?? 1, unitMinor: s.priceMinor, qty: l.qty }];
  });
}

function applyTieredDeal(
  deal: Deal,
  units: { key: string; minor: number }[],
  taken: Set<string>,
  discounts: CartDiscount[],
  nudges: DealNudge[],
): void {
  const tiers: DealTier[] = (deal.tiers ?? [])
    .filter((t) => Number.isInteger(t.quantity) && t.quantity >= 2 && t.unitPriceMinor >= 0)
    .slice()
    .sort((a, b) => a.quantity - b.quantity);
  if (!tiers.length) return;
  let active: DealTier | undefined;
  let next: DealTier | undefined;
  for (const t of tiers) {
    if (t.quantity <= units.length) active = t;
    else {
      next = t;
      break;
    }
  }
  if (active) {
    for (const u of units) taken.add(u.key);
    const fullMinor = units.reduce((n, u) => n + u.minor, 0);
    const amountMinor = fullMinor - units.length * active.unitPriceMinor;
    if (amountMinor > 0) {
      discounts.push({ dealId: deal.id, title: `${deal.title} · ${active.headline ?? deal.headline}`, amountMinor });
    }
  }
  if (next) {
    nudges.push({
      dealId: deal.id,
      title: deal.title,
      quantity: next.quantity,
      priceMinor: next.quantity * next.unitPriceMinor,
      unitPriceMinor: next.unitPriceMinor,
      missing: next.quantity - units.length,
    });
  }
}

function applyFixedDeal(
  deal: Deal,
  units: { key: string; minor: number }[],
  taken: Set<string>,
  discounts: CartDiscount[],
  nudges: DealNudge[],
): void {
  if (!deal.quantity || deal.quantity < 2 || deal.priceMinor === null || deal.priceMinor < 0) return;
  const size = deal.quantity;
  const groups = Math.floor(units.length / size);
  const inGroups = units.slice(0, groups * size);
  for (const u of inGroups) taken.add(u.key);
  const grouped = inGroups.reduce((n, u) => n + u.minor, 0);
  const amountMinor = grouped - groups * deal.priceMinor;
  if (groups > 0 && amountMinor > 0) discounts.push({ dealId: deal.id, title: `${deal.title} · ${deal.headline}`, amountMinor });
  const leftover = units.length % size;
  if (leftover > 0) nudges.push({ dealId: deal.id, title: deal.title, quantity: size, priceMinor: deal.priceMinor, missing: size - leftover });
}

/** The discount lines, total discount and "add N more" nudges for a basket. Pure; money in whole minor units. */
export function applyDeals(lines: DealLine[], deals: Deal[]): DealResult {
  const discounts: CartDiscount[] = [];
  const nudges: DealNudge[] = [];
  /** Units already grouped by an earlier deal, as "<line uid>#<n>". */
  const taken = new Set<string>();
  for (const deal of deals) {
    if (deal.kind !== 'bundle') continue;
    const members = new Set(deal.productUids);
    const units: { key: string; minor: number }[] = [];
    for (const l of lines) {
      if (!members.has(l.productUid) || l.packSize !== 1) continue;
      for (let i = 0; i < l.qty; i++) if (!taken.has(`${l.uid}#${i}`)) units.push({ key: `${l.uid}#${i}`, minor: l.unitMinor });
    }
    if (!units.length) continue;
    units.sort((a, b) => b.minor - a.minor);
    if (deal.tiers?.length) applyTieredDeal(deal, units, taken, discounts, nudges);
    else applyFixedDeal(deal, units, taken, discounts, nudges);
  }
  return { discounts, discountMinor: discounts.reduce((n, d) => n + d.amountMinor, 0), nudges };
}
