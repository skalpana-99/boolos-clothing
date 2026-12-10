/*
 * Random product grids: the browser shuffles the grid's products with a number kept for 30 minutes in that tab
 * (sessionStorage), so the order stays put while the visitor browses and changes on a later visit. It is not tied to
 * the shopper's sign-in, and the page itself stays the same for everyone, so it can still be cached.
 */
export const SHUFFLE_KEY = 'co-grid-order';
export const SHUFFLE_MINUTES = 30;

/** The same seed always gives the same order (mulberry32, then Fisher-Yates). */
export function shuffled<T>(items: T[], seed: number): T[] {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** This tab's seed: the stored one while it is fresh, otherwise a new one. Storage may be blocked; then each load differs. */
export function tabSeed(storage: Pick<Storage, 'getItem' | 'setItem'> | null, now = Date.now()): number {
  try {
    const kept = JSON.parse(storage?.getItem(SHUFFLE_KEY) ?? 'null');
    if (kept && typeof kept.seed === 'number' && now - kept.at < SHUFFLE_MINUTES * 60_000) return kept.seed;
  } catch { /* unreadable: make a new one */ }
  const seed = Math.floor(Math.random() * 2 ** 31);
  try { storage?.setItem(SHUFFLE_KEY, JSON.stringify({ seed, at: now })); } catch { /* storage blocked */ }
  return seed;
}
