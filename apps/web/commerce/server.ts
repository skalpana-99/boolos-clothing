import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { env } from '../src/lib/env.ts';
import { buildPorts } from '../src/lib/ports-build.ts';
import { handleRpc, SECRET_HEADER } from '../src/lib/ports-remote.ts';

/*
 * The private commerce service: cart, checkout, orders, accounts and the ERP keys live here, never on the public web
 * server. Two Railway services run this same file, with no public domain:
 *   COMMERCE_ROLE=api   answers the web server's ports calls (POST /rpc/<call>, with the shared secret).
 *   COMMERCE_ROLE=sync  runs the ERP feed sync into the shop's Postgres every few seconds (and, with erp.push on, takes
 *                       the ERP's changes from its SQS queue as they happen), and settles paid orders in the background
 *                       (a shopper who pays and never comes back still gets their order).
 * Both answer GET /health for Railway's health check.
 */
const role = env.commerceRole;
if (role !== 'api' && role !== 'sync') throw new Error('COMMERCE_ROLE must be api or sync');

const ports = buildPorts();
const mock = env.portsAdapter === 'mock';
if (role === 'sync') {
  // On the mock there is no ERP feed: the worker just stays up (health only) so the service is ready for the connector.
  if (ports.feedSync) ports.feedSync.start();
  else if (!mock) throw new Error('COMMERCE_ROLE=sync needs PORTS_ADAPTER=storefront with erp.feedSync enabled');
  // The push queue (site.config.json erp.push, off by default): changes as they happen; the feed sync stays the fallback.
  ports.pushQueue?.start();
}

// Settle orders whose shopper never came back: every 30 s, in ONE service only. The mock's payments live in the api
// service's memory, so on the mock the api settles; with a real ERP the sync worker does.
const SETTLE_EVERY_MS = 30_000;
if ((mock && role === 'api') || (!mock && role === 'sync')) {
  const settle = () => ports.settlePending().then(
    (r) => { if (r.checked) console.log(JSON.stringify({ event: 'settle_pending', checked: r.checked })); },
    (err) => console.error(JSON.stringify({ event: 'settle_pending_failed', error: err instanceof Error ? err.message : String(err) })),
  );
  setInterval(settle, SETTLE_EVERY_MS).unref();
}

const secret = Buffer.from(env.commerceSecret);
const authorised = (given: string | string[] | undefined) => {
  const b = Buffer.from(typeof given === 'string' ? given : '');
  return secret.length > 0 && b.length === secret.length && timingSafeEqual(b, secret);
};
const MAX_BODY = 256 * 1024;

const server = createServer((req, res) => {
  const reply = (status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  const url = new URL(req.url ?? '/', 'http://commerce');
  if (req.method === 'GET' && url.pathname === '/health') {
    if (role === 'sync' && ports.feedSync) void ports.feedSync.status().then((s) => reply(200, { ok: true, role, sync: s.last?.status ?? null }), () => reply(200, { ok: true, role }));
    else reply(200, { ok: true, role });
    return;
  }
  const m = /^\/rpc\/([A-Za-z.]{1,40})$/.exec(url.pathname);
  if (role !== 'api' || req.method !== 'POST' || !m) return reply(404, { failed: true });
  if (!authorised(req.headers[SECRET_HEADER])) return reply(401, { failed: true });
  const chunks: Buffer[] = [];
  let size = 0;
  req.on('data', (c: Buffer) => {
    size += c.length;
    if (size > MAX_BODY) req.destroy();
    else chunks.push(c);
  });
  req.on('end', async () => {
    let args: unknown;
    try {
      args = JSON.parse(Buffer.concat(chunks).toString('utf8') || '[]');
    } catch {
      return reply(400, { failed: true });
    }
    const out = await handleRpc(ports, m[1], args);
    reply(out.status, out.body);
  });
});

const port = Number(process.env.PORT ?? 4400);
// Railway's private network is IPv6; "::" also accepts IPv4 locally.
server.listen(port, '::', () => console.log(JSON.stringify({ event: 'commerce_listening', role, port, adapter: env.portsAdapter })));

const stop = () => server.close(() => process.exit(0));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
