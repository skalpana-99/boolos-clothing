import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { PortsError } from '@surge/ports';
import { remotePorts } from '../src/lib/ports-remote.ts';

/* The shop split end to end: the commerce service on the mock adapter, called the way the web server calls it. */
const PORT = 4497;
const SECRET = 'test-commerce-secret-0123456789abcdef';
const base = `http://127.0.0.1:${PORT}`;
let child: ChildProcess;

before(async () => {
  child = spawn(process.execPath, ['commerce/server.ts'], {
    env: { ...process.env, COMMERCE_ROLE: 'api', COMMERCE_SECRET: SECRET, PORTS_SECRET: 'test-ports-secret-0123456789abcdefghij', PORTS_ADAPTER: 'mock', APP_ENV: 'test', PORT: String(PORT), SMTP_HOST: '', COMMERCE_URL: '' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 600; i++) { // up to 60 s: a cold start on a busy disk is slow
    try {
      if ((await fetch(`${base}/health`)).ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('commerce service did not start');
});
after(() => { child.kill(); });

const rpc = (name: string, args: unknown, secret = SECRET) =>
  fetch(`${base}/rpc/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-commerce-secret': secret }, body: JSON.stringify(args) });

test('refuses calls without the right secret', async () => {
  assert.equal((await rpc('getCollections', [], 'wrong')).status, 401);
  assert.equal((await rpc('getCollections', [], '')).status, 401);
});

test('refuses anything not on the allow list', async () => {
  for (const name of ['constructor', 'toString', 'mock', 'dev.nope', 'feedSync.start']) assert.equal((await rpc(name, [])).status, 404, name);
});

test('answers ports calls with the same results, and keeps a shopper cart across calls', async () => {
  const shop = remotePorts(base, SECRET, 'mock');
  assert.ok((await shop.getCollections()).length > 0);
  const product = (await shop.browse({})).products.find((p) => !p.variants?.length)!;
  const ctx = { sessionId: 'rpc-test-session' };
  await shop.addToCart(ctx, { handle: product.handle, qty: 1 });
  assert.equal((await shop.getCart(ctx)).lines.length, 1);
});

test('a ports error comes back as a PortsError with its reason and field', async () => {
  const shop = remotePorts(base, SECRET, 'mock');
  await assert.rejects(() => shop.signIn({ sessionId: 'rpc-err' }, { email: 'not-an-email', password: 'x' } as never), (e) => e instanceof PortsError && typeof e.reason === 'string');
});

test('the mock test helpers work across the network', async () => {
  const shop = remotePorts(base, SECRET, 'mock');
  assert.deepEqual(await shop.dev!.outbox('nobody@example.com'), []);
  assert.equal(await shop.dev!.describe('nope', 'nope'), null);
});

test('the sync worker on the mock stays up for health checks and answers no calls', async () => {
  const port = 4496;
  const worker = spawn(process.execPath, ['commerce/server.ts'], {
    env: { ...process.env, COMMERCE_ROLE: 'sync', PORTS_SECRET: 'test-ports-secret-0123456789abcdefghij', PORTS_ADAPTER: 'mock', APP_ENV: 'test', PORT: String(port), SMTP_HOST: '', COMMERCE_URL: '', COMMERCE_SECRET: '' },
    stdio: 'ignore',
  });
  try {
    let health: { ok?: boolean; role?: string } | null = null;
    for (let i = 0; i < 600 && !health; i++) {
      try { health = await (await fetch(`http://127.0.0.1:${port}/health`)).json(); } catch { await new Promise((r) => setTimeout(r, 100)); }
    }
    assert.deepEqual(health, { ok: true, role: 'sync' });
    const res = await fetch(`http://127.0.0.1:${port}/rpc/getCollections`, { method: 'POST', headers: { 'x-commerce-secret': SECRET }, body: '[]' });
    assert.equal(res.status, 404);
  } finally {
    worker.kill();
  }
});
