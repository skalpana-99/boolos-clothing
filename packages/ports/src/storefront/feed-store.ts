
/*
 * Where the storefront adapter keeps what the ERP connector's change feed has told it, so page requests read the shop's
 * own copy and never wait on the ERP. Two stores: in memory (here; tests, local work) and Postgres (pg-feed-store.ts;
 * a shop, in its own `shop` schema). The feed sync (sync.ts) is the only writer; the adapter (backend.ts) reads.
 *
 * What is kept:
 *   - one row per listing, collection, delivery zone, pickup location and the channel's settings, from the feed;
 *   - the feed CURSOR (the last sequence number applied), saved in the same transaction as the rows it covers, so a
 *     run that dies half way carries on from the last whole page;
 *   - the latest stock, price and size sweeps (they move without a feed row);
 *   - the last run: when, how it went, how long it took, the error words if it failed.
 */

export type Wire = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * `order`: the ERP's progress for one of the shop's orders, keyed by its orderId (the connector's storefront_uid).
 * `pack`: a Pack Offer of this channel (multi-buy deal), keyed by its pack_uid.
 * `allOrder`: the order of the All products page (connector `all_products_order`, DL-502), one row keyed `all`.
 */
export type ItemKind = 'listing' | 'collection' | 'zone' | 'pickup' | 'settings' | 'order' | 'pack' | 'allOrder';

/** One change to the kept rows: put a value, delete a key, or empty a kind (a complete collection list replaces all). */
export type Op = { kind: ItemKind; key: string; value: Wire | null } | { kind: ItemKind; clear: true };

export interface Sweeps {
  stock: Wire[];
  prices: Wire[];
  variantPrices: Wire[];
  variants: Wire[];
  options: Wire;
  at: string;
}

export interface FeedSnapshot {
  seq: number;
  items: Record<ItemKind, Map<string, Wire>>;
  sweeps: Sweeps | null;
}

export interface SyncRun {
  status: 'ok' | 'failed' | 'timed_out';
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  /** Changes applied in this run. */
  changes: number;
  /** The cursor after the run. */
  seq: number;
  error: string | null;
  /** When the last run that finished well ended (kept across failures). */
  lastOkAt: string | null;
}

export interface FeedStore {
  /** Run `fn` only if no other copy of the shop is syncing; `{ ran: false }` straight away otherwise. */
  tryLock<T>(fn: () => Promise<T>): Promise<{ ran: true; value: T } | { ran: false }>;
  cursor(): Promise<number>;
  /** Apply one page of the feed and move the cursor to `nextSeq`, all or nothing. */
  applyPage(ops: Op[], nextSeq: number): Promise<void>;
  saveSweeps(s: Sweeps): Promise<void>;
  snapshot(): Promise<FeedSnapshot>;
  recordRun(r: SyncRun): Promise<void>;
  lastRun(): Promise<SyncRun | null>;
}

/** The ops one feed change means for a channel. Pure: the memory and Postgres stores apply the same ops. */
export function opsFor(c: Wire, channel: string): Op[] {
  const p = (c.payload ?? {}) as Wire;
  if (c.kind === 'listing') {
    const uid = p.storefront_uid ?? c.storefront_uid;
    if (!uid) return [];
    if (p.deleted) return [{ kind: 'listing', key: String(uid), value: null }];
    return p.handle ? [{ kind: 'listing', key: String(uid), value: p }] : [];
  }
  if (c.kind === 'collection') {
    // DL-502: the reserved Web Collection `all` is an ORDER, never a collection; it comes without a handle.
    if (p.all_order) {
      const a = p.all_order as Wire;
      if (a.channel && a.channel !== channel) return []; // another channel's order
      return [{ kind: 'allOrder', key: 'all', value: a.deleted || !Array.isArray(a.members) ? null : a }];
    }
    if (Array.isArray(p.collections) && p.complete) {
      return [{ kind: 'collection', clear: true }, ...(p.collections as Wire[]).filter((x) => x?.handle && !x.deleted).map((x) => ({ kind: 'collection' as const, key: String(x.handle), value: x }))];
    }
    if (!p.handle) return [];
    return [{ kind: 'collection', key: String(p.handle), value: p.deleted ? null : p }];
  }
  if (c.kind === 'delivery_settings' && p.channel === channel) {
    const ops: Op[] = [{ kind: 'settings', key: channel, value: p }];
    if (Array.isArray(p.zones)) ops.push({ kind: 'zone', clear: true }, ...(p.zones as Wire[]).map((z) => ({ kind: 'zone' as const, key: String(z.zone), value: z })));
    return ops;
  }
  if (c.kind === 'delivery_zone' && p.zone) return [{ kind: 'zone', key: String(p.zone), value: p.deleted || p.channel !== channel ? null : p }];
  if (c.kind === 'pack') {
    const uid = p.pack_uid ?? c.storefront_uid;
    if (!uid) return [];
    return [{ kind: 'pack', key: String(uid), value: p.deleted || p.channel !== channel ? null : p }];
  }
  if (c.kind === 'pickup_location' && p.location) return [{ kind: 'pickup', key: String(p.location), value: p.deleted || p.channel !== channel ? null : p }];
  return [];
}

export const emptyItems = (): FeedSnapshot['items'] => ({ listing: new Map(), collection: new Map(), zone: new Map(), pickup: new Map(), settings: new Map(), order: new Map(), pack: new Map(), allOrder: new Map() });

function applyOps(items: FeedSnapshot['items'], ops: Op[]): void {
  for (const op of ops) {
    if ('clear' in op) items[op.kind].clear();
    else if (op.value === null) items[op.kind].delete(op.key);
    else items[op.kind].set(op.key, op.value);
  }
}

/** In memory, for tests and local work. One process only, so the lock is a flag. */
export class MemoryFeedStore implements FeedStore {
  private seq = 0;
  private items = emptyItems();
  private sweeps: Sweeps | null = null;
  private run: SyncRun | null = null;
  private busy = false;

  async tryLock<T>(fn: () => Promise<T>) {
    if (this.busy) return { ran: false } as const;
    this.busy = true;
    try {
      return { ran: true, value: await fn() } as const;
    } finally {
      this.busy = false;
    }
  }
  async cursor() {
    return this.seq;
  }
  async applyPage(ops: Op[], nextSeq: number) {
    applyOps(this.items, ops);
    this.seq = nextSeq;
  }
  async saveSweeps(s: Sweeps) {
    this.sweeps = s;
  }
  async snapshot(): Promise<FeedSnapshot> {
    return { seq: this.seq, items: this.items, sweeps: this.sweeps };
  }
  async recordRun(r: SyncRun) {
    this.run = r;
  }
  async lastRun() {
    return this.run;
  }
}
