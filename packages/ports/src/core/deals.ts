import type { CartDiscount, Deal, DealNudge } from '../contract.ts';
import type { Sellable } from './backend.ts';

/*
 * Multi-buy deal pricing ("any 2 vests for LKR 2,290"), the rule the approved design uses:
 *   - Deals are taken in list order. A deal's units are the basket units whose product is in deal.productUids, whose
 *     variant holds a single item (packSize 1), and that no earlier deal has already grouped: a unit joins at most one
 *     deal, so overlapping deals never count it twice. (Which deal should win an overlap is a merchant decision still
 *     open; until then the list order decides.) Packs and Change Packs never join a bundle.
 *   - Quantities count as separate units (qty 2 of one vest is a pair).
 *   - Units are sorted by unit price, highest first, and taken in groups of `quantity`. Each full group costs
 *     `priceMinor`; leftover units pay full price.
 *   - Discount = full price of the grouped units - the bundle prices. No floor: the bundle price caps the group.
 * `pack` deals need nothing here: their saving is already in the pack price.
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

/** The discount lines, total discount and "add N more" nudges for a basket. Pure; money in whole minor units. */
export function applyDeals(lines: DealLine[], deals: Deal[]): DealResult {
  const discounts: CartDiscount[] = [];
  const nudges: DealNudge[] = [];
  /** Units already grouped by an earlier deal, as "<line uid>#<n>". */
  const taken = new Set<string>();
  for (const deal of deals) {
    if (deal.kind !== 'bundle' || !deal.quantity || deal.quantity < 2 || deal.priceMinor === null || deal.priceMinor < 0) continue;
    const size = deal.quantity;
    const members = new Set(deal.productUids);
    const units: { key: string; minor: number }[] = [];
    for (const l of lines) {
      if (!members.has(l.productUid) || l.packSize !== 1) continue;
      for (let i = 0; i < l.qty; i++) if (!taken.has(`${l.uid}#${i}`)) units.push({ key: `${l.uid}#${i}`, minor: l.unitMinor });
    }
    if (!units.length) continue;
    units.sort((a, b) => b.minor - a.minor);
    const groups = Math.floor(units.length / size);
    const inGroups = units.slice(0, groups * size);
    for (const u of inGroups) taken.add(u.key);
    const grouped = inGroups.reduce((n, u) => n + u.minor, 0);
    const amountMinor = grouped - groups * deal.priceMinor;
    if (groups > 0 && amountMinor > 0) discounts.push({ dealId: deal.id, title: `${deal.title} · ${deal.headline}`, amountMinor });
    const leftover = units.length % size;
    if (leftover > 0) nudges.push({ dealId: deal.id, title: deal.title, quantity: size, priceMinor: deal.priceMinor, missing: size - leftover });
  }
  return { discounts, discountMinor: discounts.reduce((n, d) => n + d.amountMinor, 0), nudges };
}
