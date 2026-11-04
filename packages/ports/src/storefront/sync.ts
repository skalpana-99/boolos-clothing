import type { FeedStore, SyncRun } from './feed-store.ts';

/*
 * The feed sync: a timed job inside the shop server (DC, 3 Nov 2026: no separate worker service; each shop keeps its
 * shop server, Strapi and Postgres). Every `intervalMs` it pulls the ERP connector's change feed from the saved cursor,
 * then the stock, price and size sweeps, into the FeedStore the adapter reads pages from.
 *
 * Safe by construction:
 *   - one copy at a time: each run takes the store's lock (a Postgres advisory lock) or skips;
 *   - never in a page's way: runs on its own timer, never awaited by a request, with a time limit that aborts its ERP
 *     calls; a failure is logged and recorded, and the next run waits longer (doubling, up to `maxBackoffMs`);
 *   - crash-safe: the cursor is saved with each page, so the next run carries on from the last whole page;
 *   - the timer never keeps the process alive (unref), and stop() ends it.
 */

export interface FeedSyncOptions {
  store: FeedStore;
  /** One pull: feed pages from the cursor into the store, then the sweeps. Returns how many changes it applied. */
  pull: (signal: AbortSignal) => Promise<{ changes: number }>;
  intervalMs?: number;
  /** The most one run may take; past it the run is aborted and recorded as timed_out. */
  timeoutMs?: number;
  maxBackoffMs?: number;
  /** One line per run that failed or took long. Never a key, a body or a shopper's data. */
  log?: (line: Record<string, unknown>) => void;
  now?: () => number;
}

export interface FeedSync {
  /** One run now (also what the timer does). `skipped` when another copy holds the lock. */
  runOnce(): Promise<SyncRun | 'skipped'>;
  start(): void;
  stop(): void;
  /** The last recorded run (from the store, so any copy of the shop can answer). */
  status(): Promise<{ running: boolean; nextInMs: number | null; last: SyncRun | null }>;
}

export function createFeedSync(o: FeedSyncOptions): FeedSync {
  const interval = o.intervalMs ?? 60_000;
  const limit = o.timeoutMs ?? 45_000;
  const maxBackoff = o.maxBackoffMs ?? 15 * 60_000;
  const now = o.now ?? Date.now;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let nextAt: number | null = null;
  let running = false;
  let stopped = true;

  async function runOnce(): Promise<SyncRun | 'skipped'> {
    if (running) return 'skipped';
    running = true;
    try {
      const got = await o.store.tryLock(async () => {
        const startedAt = now();
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(new Error(`the sync took longer than ${limit} ms`)), limit);
        let status: SyncRun['status'] = 'ok';
        let error: string | null = null;
        let changes = 0;
        try {
          changes = (await o.pull(ctrl.signal)).changes;
        } catch (err) {
          status = ctrl.signal.aborted ? 'timed_out' : 'failed';
          error = (err instanceof Error ? err.message : String(err)).slice(0, 300);
        } finally {
          clearTimeout(t);
        }
        const prev = await o.store.lastRun().catch(() => null);
        const finishedAt = now();
        const run: SyncRun = {
          status, error, changes,
          startedAt: new Date(startedAt).toISOString(),
          finishedAt: new Date(finishedAt).toISOString(),
          durationMs: finishedAt - startedAt,
          seq: await o.store.cursor(),
          lastOkAt: status === 'ok' ? new Date(finishedAt).toISOString() : (prev?.lastOkAt ?? null),
        };
        await o.store.recordRun(run);
        return run;
      });
      if (!got.ran) return 'skipped';
      const run = got.value;
      failures = run.status === 'ok' ? 0 : failures + 1;
      if (run.status !== 'ok') o.log?.({ at: run.finishedAt, event: 'erp_feed_sync_failed', status: run.status, error: run.error, failures, seq: run.seq });
      else if (run.durationMs > interval / 2) o.log?.({ at: run.finishedAt, event: 'erp_feed_sync_slow', duration_ms: run.durationMs, changes: run.changes });
      return run;
    } catch (err) {
      // The store itself failed (the database is down): count it as a failure and keep the timer going.
      failures += 1;
      o.log?.({ at: new Date(now()).toISOString(), event: 'erp_feed_sync_failed', status: 'failed', error: (err instanceof Error ? err.message : String(err)).slice(0, 300), failures });
      return { status: 'failed', error: String(err).slice(0, 300), changes: 0, startedAt: '', finishedAt: '', durationMs: 0, seq: -1, lastOkAt: null };
    } finally {
      running = false;
    }
  }

  function schedule(ms: number) {
    if (stopped) return;
    nextAt = now() + ms;
    timer = setTimeout(async () => {
      timer = null;
      await runOnce();
      schedule(Math.min(interval * 2 ** failures, Math.max(interval, maxBackoff)));
    }, ms);
    timer.unref?.();
  }

  return {
    runOnce,
    start() {
      if (!stopped) return;
      stopped = false;
      schedule(0);
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
      nextAt = null;
    },
    async status() {
      return { running, nextInMs: nextAt === null ? null : Math.max(0, nextAt - now()), last: await o.store.lastRun() };
    },
  };
}
