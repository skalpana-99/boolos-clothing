import { HttpError } from './errors.js';

/**
 * Bounds how many image operations run concurrently, so a burst of traffic
 * can't set an unbounded CPU/memory high-water mark. Up to `maxConcurrent`
 * run at once; up to `maxQueue` more wait; anything beyond that is shed with
 * a 503 rather than piling more decoded bitmaps into RAM.
 */
export class Semaphore {
  private active = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(
    private readonly maxConcurrent: number,
    private readonly maxQueue: number,
  ) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent && this.waiters.length >= this.maxQueue) {
      throw new HttpError(503, 'server busy, retry shortly');
    }
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.active < this.maxConcurrent) {
      this.active++;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.waiters.push(() => {
        this.active++;
        resolve();
      });
    });
  }

  private release(): void {
    this.active--;
    const next = this.waiters.shift();
    if (next) next();
  }

  /** Exposed for tests / metrics. */
  get inFlight(): number {
    return this.active;
  }
  get queued(): number {
    return this.waiters.length;
  }
}
