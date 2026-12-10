import { HttpError } from './errors.js';
import type { Config } from './config.js';

const ALLOWED_SOURCE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/tiff',
  'image/svg+xml',
]);

export interface OriginImage {
  body: Buffer;
  contentType: string;
}

export async function fetchOrigin(url: URL, cfg: Config): Promise<OriginImage> {
  let res: Response;
  try {
    res = await fetch(url, {
      // 'manual' stops fetch from transparently following a 3xx to an
      // arbitrary host BEFORE we can validate it. A redirect would let a
      // compromised/redirecting origin turn this into an SSRF (link-local,
      // internal services), so we refuse redirects entirely — a Strapi
      // uploads path or a public bucket object is always served directly.
      redirect: 'manual',
      headers: { accept: 'image/*', 'user-agent': 'image-proxy/1.0' },
      signal: AbortSignal.timeout(cfg.fetchTimeoutMs),
    });
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new HttpError(504, 'upstream fetch timed out');
    }
    throw new HttpError(502, 'upstream fetch failed');
  }

  const discard = () => res.body?.cancel().catch(() => {});

  if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
    await discard();
    throw new HttpError(502, 'upstream attempted a redirect (not allowed)');
  }
  if (res.status === 404 || res.status === 403 || res.status === 401 || res.status === 410) {
    await discard();
    throw new HttpError(404, 'image not found upstream');
  }
  if (!res.ok) {
    await discard();
    throw new HttpError(502, `upstream responded with ${res.status}`);
  }

  const contentType = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!ALLOWED_SOURCE_TYPES.has(contentType)) {
    await discard();
    throw new HttpError(502, `upstream is not a supported image (content-type: ${contentType || 'unknown'})`);
  }

  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > cfg.maxSourceBytes) {
    await discard();
    throw new HttpError(413, 'source image exceeds the size limit');
  }

  if (!res.body) {
    throw new HttpError(502, 'upstream returned an empty body');
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for await (const chunk of res.body) {
      total += chunk.length;
      if (total > cfg.maxSourceBytes) {
        // breaking out of for-await cancels the underlying stream
        throw new HttpError(413, 'source image exceeds the size limit');
      }
      chunks.push(chunk);
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new HttpError(504, 'upstream fetch timed out');
    }
    throw new HttpError(502, 'failed reading upstream body');
  }

  return { body: Buffer.concat(chunks), contentType };
}
