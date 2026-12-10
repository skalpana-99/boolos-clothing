import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { serve, type ServerType } from '@hono/node-server';
import { createApp } from '../src/server.js';
import { loadConfig, type Config } from '../src/config.js';

let origin: Server;
let originPort: number;
let pngBuffer: Buffer; // 200x100 red PNG
let alphaPngBuffer: Buffer; // 100x100 fully transparent PNG
let avifBuffer: Buffer; // 100x100 red AVIF
let gifBuffer: Buffer; // 40x40, 30-frame animated GIF (48,000 pixels across all frames)
const svgBody = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>';

beforeAll(async () => {
  pngBuffer = await sharp({
    create: { width: 200, height: 100, channels: 3, background: { r: 255, g: 0, b: 0 } },
  })
    .png()
    .toBuffer();

  alphaPngBuffer = await sharp({
    create: { width: 100, height: 100, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0 } },
  })
    .png()
    .toBuffer();

  avifBuffer = await sharp({
    create: { width: 100, height: 100, channels: 3, background: { r: 255, g: 0, b: 0 } },
  })
    .avif({ quality: 50 })
    .toBuffer();

  // Frames stacked vertically in one raw buffer; pageHeight splits them.
  const frame = 40 * 40 * 3;
  const raw = Buffer.alloc(frame * 30);
  for (let f = 0; f < 30; f++) raw.fill(f * 8, f * frame, (f + 1) * frame);
  gifBuffer = await sharp(raw, { raw: { width: 40, height: 40 * 30, channels: 3, pageHeight: 40 } })
    .gif({ delay: 100 })
    .toBuffer();

  origin = createServer((req, res) => {
    switch (req.url) {
      case '/uploads/test.png':
        res.writeHead(200, { 'content-type': 'image/png' });
        res.end(pngBuffer);
        break;
      case '/uploads/alpha.png':
        res.writeHead(200, { 'content-type': 'image/png' });
        res.end(alphaPngBuffer);
        break;
      case '/uploads/photo.avif':
        res.writeHead(200, { 'content-type': 'image/avif' });
        res.end(avifBuffer);
        break;
      case '/uploads/anim.gif':
        res.writeHead(200, { 'content-type': 'image/gif' });
        res.end(gifBuffer);
        break;
      case '/uploads/icon.svg':
        res.writeHead(200, { 'content-type': 'image/svg+xml' });
        res.end(svgBody);
        break;
      case '/uploads/notes.txt':
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('not an image');
        break;
      case '/uploads/redirect.png':
        res.writeHead(302, { location: 'https://evil.example/a.png' });
        res.end();
        break;
      case '/uploads/samesite-redirect.png':
        res.writeHead(302, { location: '/uploads/test.png' });
        res.end();
        break;
      case '/uploads/slow.png':
        setTimeout(() => {
          res.writeHead(200, { 'content-type': 'image/png' });
          res.end(pngBuffer);
        }, 200);
        break;
      default:
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('not found');
    }
  });
  await new Promise<void>((resolve) => origin.listen(0, '127.0.0.1', resolve));
  originPort = (origin.address() as AddressInfo).port;
});

afterAll(() => new Promise<void>((resolve) => origin.close(() => resolve())));

function makeConfig(overrides: Partial<Config> = {}): Config {
  // The upstream suite tests resizing, so it runs with IMAGE_TRANSFORMS on; the off switch has its own test below.
  const base = loadConfig({ STRAPI_URL: `http://127.0.0.1:${originPort}`, IMAGE_TRANSFORMS: 'true' });
  return { ...base, ...overrides };
}

function app(overrides: Partial<Config> = {}) {
  return createApp(makeConfig(overrides));
}

async function bodyBuffer(res: Response): Promise<Buffer> {
  return Buffer.from(await res.arrayBuffer());
}

describe('image proxy integration', () => {
  it('responds to /health', async () => {
    const res = await app().request('/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });

  it('reports the running sharp version on /_sv, uncached', async () => {
    const res = await app().request('/_sv');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ sharp: sharp.versions.sharp, libvips: sharp.versions.vips });
  });

  it('resizes and converts to webp', async () => {
    const res = await app().request('/img/uploads/test.png?w=50&f=webp');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const meta = await sharp(await bodyBuffer(res)).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.width).toBe(50);
    expect(meta.height).toBe(25); // aspect ratio preserved
  });

  it('keeps the source format when only resizing', async () => {
    const res = await app().request('/img/uploads/test.png?w=50');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    const meta = await sharp(await bodyBuffer(res)).metadata();
    expect(meta.format).toBe('png');
    expect(meta.width).toBe(50);
  });

  it('crops to exact dimensions with the default cover fit', async () => {
    const res = await app().request('/img/uploads/test.png?w=50&h=50&f=jpeg');
    expect(res.status).toBe(200);
    const meta = await sharp(await bodyBuffer(res)).metadata();
    expect(meta.width).toBe(50);
    expect(meta.height).toBe(50);
    expect(meta.format).toBe('jpeg');
  });

  it('never enlarges beyond the source dimensions', async () => {
    const res = await app().request('/img/uploads/test.png?w=1000');
    expect(res.status).toBe(200);
    const meta = await sharp(await bodyBuffer(res)).metadata();
    expect(meta.width).toBe(200); // source width, not 1000
  });

  it('passes the original through when no params are given', async () => {
    const res = await app().request('/img/uploads/test.png');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect((await bodyBuffer(res)).equals(pngBuffer)).toBe(true);
  });

  it('passes SVGs through untouched even with transform params', async () => {
    const res = await app().request('/img/uploads/icon.svg?w=50&f=webp');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/svg+xml');
    expect(await res.text()).toBe(svgBody);
  });

  it('supports HEAD requests with headers but no body', async () => {
    const res = await app().request('/img/uploads/test.png?w=50&f=webp', { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect((await bodyBuffer(res)).length).toBe(0);
  });

  it('rejects invalid params with 400 and a short (edge-absorbing) TTL', async () => {
    for (const qs of ['w=abc', 'w=0', 'w=99999', 'q=101', 'f=bmp', 'fit=zoom']) {
      const res = await app().request(`/img/uploads/test.png?${qs}`);
      expect(res.status, qs).toBe(400);
      // 4xx are deterministic for a URL; a short TTL lets the edge absorb floods
      expect(res.headers.get('cache-control'), qs).toBe('public, max-age=60');
    }
  });

  it('honors ERROR_CACHE_MAX_AGE=0 by falling back to no-store on 4xx', async () => {
    const res = await app({ errorCacheMaxAge: 0 }).request('/img/uploads/test.png?w=abc');
    expect(res.status).toBe(400);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('rejects unknown query keys (typos, junk params) with 400', async () => {
    for (const qs of ['width=50', 'W=50', 'utm_source=fb', 'x=1', 'w=50&bogus=1']) {
      const res = await app().request(`/img/uploads/test.png?${qs}`);
      expect(res.status, qs).toBe(400);
    }
  });

  it('rejects encoded-separator traversal with 400', async () => {
    const res = await app().request('/img/uploads/a%2f..%2f..%2fadmin/x.png');
    expect(res.status).toBe(400);
  });

  it('flattens alpha onto white (not black) when converting to jpeg', async () => {
    const res = await app().request('/img/uploads/alpha.png?f=jpeg&w=20');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    const { data } = await sharp(await bodyBuffer(res)).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeGreaterThan(240); // R ~ white, not 0 (black)
    expect(data[1]).toBeGreaterThan(240);
    expect(data[2]).toBeGreaterThan(240);
  });

  it('letterboxes fit=contain with white (not black) for jpeg output', async () => {
    const res = await app().request('/img/uploads/test.png?w=50&h=50&fit=contain&f=jpeg');
    expect(res.status).toBe(200);
    const { data } = await sharp(await bodyBuffer(res)).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeGreaterThan(240); // top-left corner sits in the padding bar
    expect(data[1]).toBeGreaterThan(240);
    expect(data[2]).toBeGreaterThan(240);
  });

  it('preserves AVIF source format when f is omitted (not silently jpeg)', async () => {
    const res = await app().request('/img/uploads/photo.avif?w=20');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/avif');
    const meta = await sharp(await bodyBuffer(res)).metadata();
    expect(meta.format).toBe('heif'); // sharp reports avif as heif
    expect(meta.compression).toBe('av1');
  });

  it('emits a strong ETag and answers If-None-Match with 304', async () => {
    const first = await app().request('/img/uploads/test.png?w=50&f=webp');
    const etag = first.headers.get('etag');
    expect(etag).toMatch(/^"[a-f0-9]{40}"$/);
    const second = await app().request('/img/uploads/test.png?w=50&f=webp', {
      headers: { 'if-none-match': etag! },
    });
    expect(second.status).toBe(304);
    expect((await bodyBuffer(second)).length).toBe(0);
    expect(second.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  });

  it('sandboxes SVG passthrough with a Content-Security-Policy', async () => {
    const res = await app().request('/img/uploads/icon.svg');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
  });

  it('sets CORS + nosniff headers on error responses too', async () => {
    const res = await app().request('/img/uploads/test.png?w=abc');
    expect(res.status).toBe(400);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('maps upstream 404 to 404 with a short TTL so the edge absorbs bad-URL floods', async () => {
    const res = await app().request('/img/uploads/missing.png?w=50');
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('public, max-age=60');
  });

  it('keeps 5xx upstream errors as no-store (transient, must not be pinned)', async () => {
    const res = await app().request('/img/uploads/notes.txt?w=50'); // non-image -> 502
    expect(res.status).toBe(502);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('blocks paths outside the allowed prefixes', async () => {
    const res = await app().request('/img/private/secret.png');
    expect(res.status).toBe(403);
  });

  it('blocks protocol-relative escapes to another origin', async () => {
    const res = await app().request('/img//evil.example/a.png');
    expect(res.status).toBe(403);
  });

  it('rejects non-image upstream content', async () => {
    const res = await app().request('/img/uploads/notes.txt?w=50');
    expect(res.status).toBe(502);
  });

  it('rejects upstream redirects that leave the origin', async () => {
    const res = await app().request('/img/uploads/redirect.png?w=50');
    expect(res.status).toBe(502);
  });

  it('rejects even same-origin upstream redirects (no auto-follow)', async () => {
    const res = await app().request('/img/uploads/samesite-redirect.png?w=50');
    expect(res.status).toBe(502);
  });

  it('sheds excess concurrent work with 503 + Retry-After instead of piling on RAM', async () => {
    const busy = app({ maxConcurrentTransforms: 1, maxTransformQueue: 0 });
    const [a, b] = await Promise.all([
      busy.request('/img/uploads/slow.png?w=20&f=webp'),
      busy.request('/img/uploads/slow.png?w=20&f=webp'),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([200, 503]);
    const shed = a.status === 503 ? a : b;
    expect(shed.headers.get('retry-after')).toBe('2');
    expect(shed.headers.get('cache-control')).toBe('no-store'); // 503 is transient
  });

  it('counts each animation frame once against MAX_INPUT_PIXELS', async () => {
    // 40x40 x 30 frames = 48,000 pixels. Opened with `animated`, sharp's
    // `height` is already all frames stacked (1,200), so multiplying by
    // `pages` again would count 1,440,000 and refuse an ordinary GIF.
    const ok = await app({ maxInputPixels: 100_000 }).request('/img/uploads/anim.gif?w=20&f=webp');
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/webp');
    const meta = await sharp(await bodyBuffer(ok), { animated: true }).metadata();
    expect(meta.pages).toBe(30); // still animated
    expect(meta.width).toBe(20);

    const tooBig = await app({ maxInputPixels: 40_000 }).request('/img/uploads/anim.gif?w=20&f=webp');
    expect(tooBig.status).toBe(413);
  });

  it('rejects sources larger than MAX_SOURCE_BYTES', async () => {
    const res = await app({ maxSourceBytes: 100 }).request('/img/uploads/test.png?w=50');
    expect(res.status).toBe(413);
  });

  it('with IMAGE_TRANSFORMS off (the default), passes the original bytes through and still refuses bad params', async () => {
    const off = createApp(loadConfig({ STRAPI_URL: `http://127.0.0.1:${originPort}` }));
    const res = await off.request('/img/uploads/test.png?w=50&f=webp');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect((await bodyBuffer(res)).equals(pngBuffer)).toBe(true);
    expect((await off.request('/img/uploads/test.png?width=50')).status).toBe(400);
  });

  it('respects a custom BASE_PATH', async () => {
    const custom = createApp(
      loadConfig({ STRAPI_URL: `http://127.0.0.1:${originPort}`, BASE_PATH: '/media', IMAGE_TRANSFORMS: 'true' }),
    );
    const res = await custom.request('/media/uploads/test.png?w=50&f=webp');
    expect(res.status).toBe(200);
    const missed = await custom.request('/img/uploads/test.png?w=50');
    expect(missed.status).toBe(404);
  });

  it('serves over a real TCP socket end-to-end', async () => {
    const server: ServerType = serve({ fetch: app().fetch, port: 0 });
    const port = (server.address() as AddressInfo).port;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/img/uploads/test.png?w=64&f=webp`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/webp');
      const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
      expect(meta.width).toBe(64);
      expect(meta.format).toBe('webp');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
