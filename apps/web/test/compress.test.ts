import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';
import { compressed } from '../src/lib/compress.ts';

const page = (type = 'text/html; charset=utf-8', status = 200, extra: Record<string, string> = {}) =>
  new Response('<h1>' + 'Innerwear Deals '.repeat(200) + '</h1>', { status, headers: { 'content-type': type, 'set-cookie': 'sc_session=x', ...extra } });
const ask = (method = 'GET', enc = 'gzip, deflate, br') => new Request('http://shop.test/', { method, headers: { 'accept-encoding': enc } });

test('a public page goes out gzipped, with its other headers kept', async () => {
  const res = compressed(ask(), page(), false);
  assert.equal(res.headers.get('content-encoding'), 'gzip');
  assert.match(res.headers.get('vary') ?? '', /Accept-Encoding/);
  assert.equal(res.headers.get('set-cookie'), 'sc_session=x');
  const body = gunzipSync(Buffer.from(await res.arrayBuffer())).toString();
  assert.ok(body.startsWith('<h1>Innerwear Deals'));
});

test('left as it is: pages about one shopper, no gzip asked for, POSTs, errors, images, already encoded', () => {
  for (const [req, res, own] of [
    [ask(), page(), true],
    [ask('GET', 'br'), page(), false],
    [ask('GET', ''), page(), false],
    [ask('POST'), page(), false],
    [ask(), page('text/html', 404), false],
    [ask(), page('image/jpeg'), false],
    [ask(), page('text/html', 200, { 'content-encoding': 'br' }), false],
  ] as const) {
    const original = res;
    assert.equal(compressed(req, original, own), original);
  }
});

test('XML and JSON (the sitemap, feeds) are compressed too', () => {
  assert.equal(compressed(ask(), page('application/xml'), false).headers.get('content-encoding'), 'gzip');
  assert.equal(compressed(ask(), page('application/json'), false).headers.get('content-encoding'), 'gzip');
});
