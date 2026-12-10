# image-proxy

> **Comfort Outlet copy** of [kavinda-surge/image-proxy](https://github.com/kavinda-surge/image-proxy) at `223f2a5`, kept
> here so the shop's whole setup lives in one repo. Its job here is to keep the CMS address out of the shop's pages: the
> shop links photos to this proxy (`IMAGE_PROXY_URL` on the web service), and the proxy fetches them from Strapi over
> Railway's private network. One change from upstream: **resizing is off unless `IMAGE_TRANSFORMS=true`**, so photos
> pass through untouched. It is its own npm project (own `package-lock.json`, built by its Dockerfile), outside the pnpm
> workspace. Railway service: root directory `apps/image-proxy`.

A small, self-contained image optimization service built on [Sharp](https://sharp.pixelplumbing.com/). It sits between an Astro frontend and a Strapi CMS: Astro requests images through this proxy with transform parameters in the URL, the proxy fetches the original from Strapi, transforms it, and Cloudflare caches the result at the edge.

```
Browser ──▶ Cloudflare edge (cache) ──▶ image-proxy (Railway, Sharp) ──▶ Strapi /uploads
```

Everything project-specific is controlled through environment variables, so the same service can be deployed per project with no code changes.

## URL API

```
GET {BASE_PATH}/uploads/<file>?w=800&h=600&q=80&f=webp&fit=cover
```

| Param | Meaning | Values | Default |
|-------|---------|--------|---------|
| `w` | Target width (px) | `1`–`MAX_WIDTH` | source width |
| `h` | Target height (px) | `1`–`MAX_HEIGHT` | source height |
| `q` | Quality | `1`–`100` | `DEFAULT_QUALITY` (AVIF: `DEFAULT_AVIF_QUALITY`) |
| `f` | Output format | from `ALLOWED_FORMATS` (`jpg` = alias for `jpeg`) | source format |
| `fit` | Resize strategy when both `w` and `h` are given | `cover`, `contain`, `fill`, `inside`, `outside` | `cover` |

Behavior worth knowing:

- **Empty query → passthrough.** With no query string at all the original bytes are proxied untouched (still cached at the edge).
- **Unknown query keys are rejected (400).** A typo like `?width=800` (instead of `w`) or a stray `?utm_source=…` is an error, not a silent full-size passthrough — this keeps a mistake from shipping multi-MB originals and prevents junk params from fragmenting the edge cache.
- **Explicit formats only.** The proxy never negotiates format from the `Accept` header — every URL maps to exactly one cached object, which is what makes Cloudflare caching safe on any plan. Use `<picture>` with `f=avif` / `f=webp` sources instead (example below).
- **Out-of-range params are rejected (400), not clamped**, so every cached variant is one you deliberately created.
- **Never upscales.** `w=2000` on a 800px source returns the 800px image. For `fit=cover`/`fill` with both `w` and `h`, an undersized source returns a smaller image of the *requested* aspect ratio rather than an off-ratio crop.
- **Transparency → JPEG** flattens onto white (not black); alpha is preserved for webp/avif/png/gif.
- **`fit=contain` letterboxes** with white for JPEG output and transparent for alpha-capable formats.
- **Colour is preserved.** The ICC profile is kept (so Display P3 / wide-gamut sources don't shift), while other metadata (EXIF, etc.) is stripped. EXIF orientation is applied first.
- **SVGs pass through untouched**, transform params ignored (rasterizing an SVG is never what you want from an `<img>` tag), and are served with a `Content-Security-Policy: sandbox` so a malicious upload can't execute script on the image host.
- **Animated GIF/WebP** stay animated when output is `gif`/`webp`; other output formats get the first frame.
- **TIFF sources** are always converted (to JPEG unless `f=` says otherwise) — TIFF is an accepted input but not an output format.
- **PNG is lossless by default;** `DEFAULT_QUALITY` does not apply to PNG. Passing `?q=` on a PNG opts into palette quantization at that quality.
- **Upstream redirects are refused** (a Strapi uploads path / bucket object is always served directly) — this closes an SSRF vector where a redirecting origin could point the fetch at an internal host.
- **Strong `ETag` + `304`.** Successful responses carry an `ETag`; conditional `If-None-Match` requests get a cheap `304` (useful whenever a Cloudflare or browser revalidation fires).
- **Errors are `Cache-Control: no-store`** so a transient Strapi failure is never pinned into the edge cache. CORS + `nosniff` headers are set on every response, including errors.

## Security model

The proxy is origin-locked: it will only ever fetch from the origin of `STRAPI_URL`, under the path prefixes in `ALLOWED_PATH_PREFIXES`. Dot-segment traversal (including percent-encoded), protocol-relative tricks, backslashes, control characters, and upstream redirects that leave the origin are all rejected. Source size (`MAX_SOURCE_BYTES`), fetch time (`FETCH_TIMEOUT_MS`), and output dimensions (`MAX_WIDTH`/`MAX_HEIGHT`) are capped.

## Environment variables

Only `STRAPI_URL` is required. See [.env.example](.env.example) for the full annotated list.

| Variable | Default | Purpose |
|----------|---------|---------|
| `STRAPI_URL` | — (required) | Upstream origin (only scheme+host+port are used) |
| `BASE_PATH` | `/img` | Route prefix the proxy serves |
| `ALLOWED_PATH_PREFIXES` | `/uploads/` | Comma-separated upstream path allowlist |
| `PORT` | `3000` | Listen port (Railway injects this) |
| `ALLOWED_FORMATS` | `webp,avif,jpeg,png` | Formats accepted for `?f=` |
| `MAX_WIDTH` / `MAX_HEIGHT` | `4000` | Upper bound for `w`/`h` |
| `DEFAULT_QUALITY` | `80` | Quality when `?q=` absent |
| `DEFAULT_AVIF_QUALITY` | `55` | AVIF-specific default (AVIF's scale runs lower) |
| `CACHE_MAX_AGE` | `31536000` | `max-age` on successful responses |
| `CACHE_IMMUTABLE` | `true` | Append `immutable` (safe: Strapi hashes filenames) |
| `FETCH_TIMEOUT_MS` | `10000` | Upstream fetch timeout |
| `MAX_SOURCE_BYTES` | `26214400` | Max source image size (25 MiB) |
| `MAX_INPUT_PIXELS` | `100000000` | Max source pixel count, all frames (decompression-bomb guard) |
| `TRANSFORM_TIMEOUT_MS` | `15000` | Per-image Sharp processing deadline |
| `SHARP_CONCURRENCY` | `0` | libvips threads per op (`0` = one per core) |
| `MAX_CONCURRENT_TRANSFORMS` | `4` | Max fetch+transform ops at once (burst / RAM guard); extras queue |
| `MAX_TRANSFORM_QUEUE` | `20` | Max requests waiting for a slot before shedding with 503 |
| `ERROR_CACHE_MAX_AGE` | `60` | Short TTL on 4xx so the edge absorbs bad-URL floods (`0` = no-store) |
| `KEEP_ALIVE_TIMEOUT_MS` | `75000` | HTTP keep-alive idle timeout (kept above the edge proxy's reuse window) |
| `IMAGE_TRANSFORMS` | `false` | Comfort Outlet: resizing and format changes on or off. Off = every photo passes through as uploaded |

## Local development

```bash
cp .env.example .env   # set STRAPI_URL
npm install
npm run dev            # tsx watch on :3000
npm test               # vitest (spins up a fake origin, checks real output dimensions/formats)
```

Try it: `http://localhost:3000/img/uploads/<some-file>.jpg?w=400&f=webp`

## Deploying to Railway

1. Push this repo to GitHub and create a Railway service from it. The included [Dockerfile](Dockerfile) and [railway.json](railway.json) are picked up automatically (health check on `/health`, restart on failure).
2. Set `STRAPI_URL` (and any overrides) under the service's **Variables**. Do not set `PORT` — Railway injects it.
3. Add a custom domain to the service (e.g. `img.example.com`) under **Settings → Networking**.

## Cloudflare edge caching

The domain must be on Cloudflare (nameservers), with the image subdomain proxied:

1. **DNS**: `CNAME img` → your Railway domain (`<service>.up.railway.app`), proxy status **Proxied** (orange cloud).
2. **SSL/TLS → Overview**: set encryption mode to **Full (strict)** — Railway terminates TLS with a valid cert.
3. **Caching → Cache Rules** — create one rule:
   - **When**: Hostname equals `img.example.com`
   - **Then**: Eligible for cache;
     Edge TTL: **Use cache-control header if present, bypass cache if not**;
     Browser TTL: **Respect origin**.

   The service sends `public, max-age=31536000, immutable` on successes and `no-store` on every error, so the edge caches exactly the good responses and nothing else.
4. *(Optional but recommended)* **Caching → Tiered Cache → Smart Tiered Caching** — collapses cache-miss traffic from many edge POPs into one, so Sharp transforms each variant roughly once globally.

Notes:
- Cloudflare's default cache key includes the full query string — each transform variant is cached separately, which is exactly right here.
- Because filenames are content-hashed by Strapi, a *source image* change produces a new URL, so you never need to purge for content changes.
- **Config changes are different.** Lowering `DEFAULT_QUALITY`/`DEFAULT_AVIF_QUALITY` or changing transform behavior only affects URLs without an explicit `q=` — already-cached variants stay pinned at the old rendition for the TTL. After such a change, **Caching → Purge Everything** for the image hostname (or have the Astro helper always pass an explicit `q=`, making every variant fully URL-addressed).

## Astro integration

Set the proxy host **including the base path** in the Astro project's env. Folding `BASE_PATH` into the URL here keeps the helper correct no matter what `BASE_PATH` the proxy is deployed with:

```bash
# .env in the Astro project
# host + the proxy's BASE_PATH (default /img). If you set BASE_PATH=/media on the
# proxy, use https://img.example.com/media here.
PUBLIC_IMAGE_PROXY_URL=https://img.example.com/img
```

Add a tiny helper:

```ts
// src/lib/imgproxy.ts
const PROXY = import.meta.env.PUBLIC_IMAGE_PROXY_URL.replace(/\/$/, '');

export interface ImgOpts {
  w?: number;
  h?: number;
  q?: number;
  f?: 'webp' | 'avif' | 'jpeg' | 'png';
  fit?: 'cover' | 'contain' | 'fill' | 'inside' | 'outside';
}

/**
 * Turns a Strapi media URL (absolute or relative) into a proxied, optimized URL.
 * `src` may be a relative path ("/uploads/x.jpg") or an absolute Strapi/S3 URL —
 * only its pathname is used, which must fall under the proxy's ALLOWED_PATH_PREFIXES.
 */
export function optimized(src: string, opts: ImgOpts = {}): string {
  const path = src.startsWith('http') ? new URL(src).pathname : src;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(opts)) {
    if (value !== undefined) params.set(key, String(value));
  }
  const qs = params.toString();
  return `${PROXY}${path}${qs ? `?${qs}` : ''}`;
}
```

> **S3/R2 note:** with the S3 upload provider, `image.url` points at the bucket and its pathname is `/<hash>.jpg` (no `/uploads/` prefix). Set the proxy's `ALLOWED_PATH_PREFIXES=/` (or your key prefix) to match, or every image will 403.

Use it with `<picture>` so each browser gets the best format it supports — format choice stays explicit in the URL, which keeps the CF cache correct:

```astro
---
import { optimized } from '../lib/imgproxy';
const { image } = Astro.props; // Strapi media object
---
<picture>
  <source
    type="image/avif"
    srcset={`${optimized(image.url, { w: 800, f: 'avif' })} 800w, ${optimized(image.url, { w: 1600, f: 'avif' })} 1600w`}
  />
  <source
    type="image/webp"
    srcset={`${optimized(image.url, { w: 800, f: 'webp' })} 800w, ${optimized(image.url, { w: 1600, f: 'webp' })} 1600w`}
  />
  <img
    src={optimized(image.url, { w: 800, f: 'jpeg' })}
    width={image.width}
    height={image.height}
    alt={image.alternativeText ?? ''}
    loading="lazy"
    decoding="async"
  />
</picture>
```

## Endpoints

| Route | Purpose |
|-------|---------|
| `GET/HEAD {BASE_PATH}/*` | The image proxy |
| `GET /health` | Health check (used by Railway) |
| `GET /_sv` | Running sharp version and its bundled libvips, e.g. `{"sharp":"0.35.5","libvips":"8.18.7"}` (`no-store`) |

## Resource usage & cost

The proxy holds no state between requests — each source and output buffer is
freed once the response is sent (there is no in-process image cache; Cloudflare
is the cache). Memory is kept flat under load by three things:

- **`sharp.cache(false)`** — libvips' operation cache is disabled, so decoded
  bitmaps aren't retained across requests.
- **`MALLOC_ARENA_MAX=2`** (set in the Dockerfile) — caps glibc malloc arenas so
  resident memory doesn't balloon under multi-threaded libvips and then stick.
- **`MAX_CONCURRENT_TRANSFORMS`** — bounds how many fetch+transform operations
  run at once, so a traffic burst can't set an unbounded memory/CPU high-water
  mark. Extra requests queue (`MAX_TRANSFORM_QUEUE`), then shed with `503`.

Cost notes for a Railway + Cloudflare deployment:

- **Successful transforms cost CPU once per variant, globally.** After the first
  request, Cloudflare serves the cached object and Railway never sees it again.
  Enable **Tiered Cache** so misses across regions collapse to a single origin
  fetch.
- **Error floods are absorbed at the edge.** 4xx responses (including 404 for a
  missing image) carry a short `ERROR_CACHE_MAX_AGE` TTL, so a burst of bad URLs
  is served from Cloudflare after the first hit instead of each one waking
  Railway. 5xx stay `no-store` (transient — never pinned).
- **A pathological burst degrades gracefully.** Once `MAX_CONCURRENT_TRANSFORMS`
  slots and the queue are full, further requests get `503 Retry-After` instead
  of driving the instance into an OOM/CPU meltdown. Lower the concurrency on
  small instances; raise it if you have CPU/RAM headroom and want more throughput.
