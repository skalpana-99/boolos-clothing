import { createHash } from 'node:crypto';
import { Hono } from 'hono';
import sharp from 'sharp';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { Config } from './config.js';
import { HttpError } from './errors.js';
import { parseParams } from './params.js';
import { resolveUpstreamUrl } from './path.js';
import { fetchOrigin } from './origin.js';
import { transformImage } from './transform.js';
import { Semaphore } from './semaphore.js';

// Hono's Data type accepts ArrayBuffer but not Node Buffer; the slice also
// trims any pooling offset a Buffer may carry.
function toArrayBuffer(buf: Buffer): ArrayBuffer {
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

function strongEtag(data: Buffer): string {
  return `"${createHash('sha1').update(data).digest('hex')}"`;
}

export function createApp(cfg: Config) {
  const app = new Hono();
  // Bounds concurrent fetch+transform work so a traffic burst can't run RAM
  // or CPU away. Cheap request validation happens outside this, so malformed
  // requests are rejected without ever occupying a slot.
  const gate = new Semaphore(cfg.maxConcurrentTransforms, cfg.maxTransformQueue);

  // 4xx are deterministic for a given URL (bad params, blocked path) or nearly
  // so (404); giving them a short TTL lets Cloudflare absorb a flood of bad
  // URLs instead of every one bypassing the cache and hitting the origin. 5xx
  // are transient and must never be pinned at the edge.
  const setErrorCache = (c: { header: (k: string, v: string) => void }, status: number) => {
    if (status >= 400 && status < 500 && cfg.errorCacheMaxAge > 0) {
      c.header('Cache-Control', `public, max-age=${cfg.errorCacheMaxAge}`);
    } else {
      c.header('Cache-Control', 'no-store');
    }
  };

  app.use('*', async (c, next) => {
    const start = performance.now();
    await next();
    // Applied to EVERY response (success, error, notFound) so cross-origin
    // fetch() clients can read error statuses instead of an opaque CORS failure.
    c.res.headers.set('Access-Control-Allow-Origin', '*');
    c.res.headers.set('X-Content-Type-Options', 'nosniff');
    const ms = (performance.now() - start).toFixed(1);
    const query = new URL(c.req.url).search;
    console.log(`${c.req.method} ${c.req.path}${query} -> ${c.res.status} (${ms}ms)`);
  });

  app.get('/health', (c) => c.json({ status: 'ok' }));

  // Running sharp version (and the libvips it bundles). no-store so a fresh
  // deploy is visible immediately instead of a stale edge copy.
  app.get('/_sv', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ sharp: sharp.versions.sharp, libvips: sharp.versions.vips });
  });

  const route = cfg.basePath === '' ? '/*' : `${cfg.basePath}/*`;
  app.on(['GET', 'HEAD'], route, async (c) => {
    try {
      const rest = c.req.path.slice(cfg.basePath.length);
      // Cheap validation first, OUTSIDE the concurrency gate.
      // Comfort Outlet: resizing stays off unless IMAGE_TRANSFORMS=true, so photos keep their uploaded quality.
      const parsed = parseParams(c.req.query(), cfg);
      const params = cfg.transformsEnabled ? parsed : null;
      const upstream = resolveUpstreamUrl(rest, cfg);

      // The buffer-holding work (fetch + Sharp) is gated so peak memory is
      // bounded by maxConcurrentTransforms, not by inbound request rate.
      const { data, contentType, isSvg } = await gate.run(async () => {
        const source = await fetchOrigin(upstream, cfg);
        // SVGs pass through untouched: rasterizing them is never what a
        // <img src="…"> caller wants, and Sharp would otherwise do exactly that.
        const svg = source.contentType === 'image/svg+xml';
        if (params === null || svg) {
          return { data: source.body, contentType: source.contentType, isSvg: svg };
        }
        const out = await transformImage(source.body, params, cfg);
        return { data: out.data, contentType: out.contentType, isSvg: false };
      });

      const cacheControl = `public, max-age=${cfg.cacheMaxAge}${cfg.cacheImmutable ? ', immutable' : ''}`;
      const etag = strongEtag(data);

      c.header('Cache-Control', cacheControl);
      c.header('ETag', etag);

      // A scripted SVG served inline executes on this origin on direct
      // navigation; sandbox it so a malicious upload cannot become stored XSS
      // on the image host. <img>/<picture> rendering is unaffected.
      if (isSvg) {
        c.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
      }

      const inm = c.req.header('if-none-match');
      if (inm && inm.split(',').some((t) => t.trim() === etag)) {
        return c.body(null, 304);
      }

      c.header('Content-Type', contentType);
      c.header('Content-Length', String(data.byteLength));

      if (c.req.method === 'HEAD') return c.body(null);
      return c.body(toArrayBuffer(data));
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      const message = err instanceof HttpError ? err.message : 'internal error';
      if (status >= 500) {
        console.error(`error serving ${c.req.path}:`, err);
      }
      setErrorCache(c, status);
      if (status === 503) c.header('Retry-After', '2');
      return c.json({ error: message }, status as ContentfulStatusCode);
    }
  });

  app.notFound((c) => {
    setErrorCache(c, 404);
    return c.json({ error: 'not found' }, 404);
  });

  return app;
}
