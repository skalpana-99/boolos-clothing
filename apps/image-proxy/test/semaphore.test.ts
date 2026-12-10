import { describe, expect, it } from 'vitest';
import { Semaphore } from '../src/semaphore.js';
import { HttpError } from '../src/errors.js';

/** A promise plus its resolver, for holding a task open on demand. */
function deferred<T = void>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('Semaphore', () => {
  it('runs up to maxConcurrent tasks at once', async () => {
    const sem = new Semaphore(2, 10);
    const gateA = deferred();
    const gateB = deferred();
    const gateC = deferred();

    const a = sem.run(() => gateA.promise);
    const b = sem.run(() => gateB.promise);
    const c = sem.run(() => gateC.promise);

    // two slots are filled; the third is queued, not running
    await Promise.resolve();
    expect(sem.inFlight).toBe(2);
    expect(sem.queued).toBe(1);

    gateA.resolve();
    await a;
    // the queued task now takes the freed slot
    await Promise.resolve();
    expect(sem.inFlight).toBe(2);
    expect(sem.queued).toBe(0);

    gateB.resolve();
    gateC.resolve();
    await Promise.all([b, c]);
    expect(sem.inFlight).toBe(0);
  });

  it('sheds with a 503 HttpError when concurrency and queue are both full', async () => {
    const sem = new Semaphore(1, 1);
    const gate = deferred();

    const running = sem.run(() => gate.promise); // fills the single slot
    const queued = sem.run(() => Promise.resolve('queued')); // fills the queue
    await Promise.resolve();

    let thrown: unknown;
    try {
      await sem.run(() => Promise.resolve('nope')); // nothing left -> shed
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(HttpError);
    expect((thrown as HttpError).status).toBe(503);

    gate.resolve();
    await Promise.all([running, queued]);
    expect(sem.inFlight).toBe(0);
    expect(sem.queued).toBe(0);
  });

  it('releases the slot even when the task throws', async () => {
    const sem = new Semaphore(1, 0);
    await expect(sem.run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    // slot was released, so the next task runs fine
    await expect(sem.run(() => Promise.resolve('ok'))).resolves.toBe('ok');
    expect(sem.inFlight).toBe(0);
  });
});
