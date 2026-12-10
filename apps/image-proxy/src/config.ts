export type Env = Record<string, string | undefined>;

export interface Config {
  port: number;
  /** Route prefix this proxy serves, e.g. '/img'. Empty string = served at root. */
  basePath: string;
  /** Upstream origin images are fetched from. Only its origin (scheme + host + port) is used. */
  strapiUrl: URL;
  /** Upstream pathname prefixes that may be fetched, each normalized to a trailing slash. */
  allowedPathPrefixes: string[];
  allowedFormats: Set<string>;
  maxWidth: number;
  maxHeight: number;
  defaultQuality: number;
  defaultAvifQuality: number;
  cacheMaxAge: number;
  cacheImmutable: boolean;
  fetchTimeoutMs: number;
  maxSourceBytes: number;
  /** Reject source images whose total pixel count (all animation frames) exceeds this. */
  maxInputPixels: number;
  /** Per-image Sharp processing deadline, in whole seconds (min 1). */
  transformTimeoutSeconds: number;
  /** libvips worker threads per operation; 0 leaves Sharp's default (one per core). */
  sharpConcurrency: number;
  /** http keep-alive timeouts, tuned to sit above a fronting proxy's idle-reuse window. */
  keepAliveTimeoutMs: number;
  /** Max fetch+transform operations running at once (burst / memory guard). */
  maxConcurrentTransforms: number;
  /** Max requests allowed to wait for a slot before shedding with 503. */
  maxTransformQueue: number;
  /** max-age (seconds) sent on 4xx client errors so the edge absorbs bad-URL floods; 0 = no-store. */
  errorCacheMaxAge: number;
  /** IMAGE_TRANSFORMS: when false (the default here), ?w/h/q/f/fit are still checked but ignored and the original bytes pass through untouched. */
  transformsEnabled: boolean;
}

function intVar(env: Env, name: string, def: number, min: number, max: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return def;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}, got "${raw}"`);
  }
  return n;
}

function boolVar(env: Env, name: string, def: boolean): boolean {
  const raw = env[name];
  if (raw === undefined || raw === '') return def;
  if (['true', '1', 'yes'].includes(raw.toLowerCase())) return true;
  if (['false', '0', 'no'].includes(raw.toLowerCase())) return false;
  throw new Error(`${name} must be true or false, got "${raw}"`);
}

const KNOWN_FORMATS = new Set(['webp', 'avif', 'jpeg', 'png', 'gif']);

export function loadConfig(env: Env = process.env): Config {
  const rawUrl = env.STRAPI_URL;
  if (!rawUrl) {
    throw new Error('STRAPI_URL is required (e.g. https://cms.example.com)');
  }
  let strapiUrl: URL;
  try {
    strapiUrl = new URL(rawUrl);
  } catch {
    throw new Error(`STRAPI_URL is not a valid URL: "${rawUrl}"`);
  }
  if (strapiUrl.protocol !== 'http:' && strapiUrl.protocol !== 'https:') {
    throw new Error(`STRAPI_URL must be http(s), got "${strapiUrl.protocol}"`);
  }
  if (strapiUrl.pathname !== '/' || strapiUrl.search !== '') {
    console.warn(
      `STRAPI_URL: only the origin (${strapiUrl.origin}) is used; ` +
        'path/query components are ignored. Use ALLOWED_PATH_PREFIXES to scope paths.',
    );
    strapiUrl = new URL(strapiUrl.origin);
  }

  const allowedPathPrefixes = (env.ALLOWED_PATH_PREFIXES ?? '/uploads/')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => (p.startsWith('/') ? p : `/${p}`))
    .map((p) => (p.endsWith('/') ? p : `${p}/`));
  if (allowedPathPrefixes.length === 0) {
    throw new Error('ALLOWED_PATH_PREFIXES must contain at least one prefix (e.g. /uploads/)');
  }

  let basePath = env.BASE_PATH ?? '/img';
  if (!basePath.startsWith('/')) basePath = `/${basePath}`;
  basePath = basePath.replace(/\/+$/, '');

  const allowedFormats = new Set(
    (env.ALLOWED_FORMATS ?? 'webp,avif,jpeg,png')
      .split(',')
      .map((f) => f.trim().toLowerCase())
      .filter(Boolean)
      .map((f) => (f === 'jpg' ? 'jpeg' : f)),
  );
  for (const f of allowedFormats) {
    if (!KNOWN_FORMATS.has(f)) {
      throw new Error(`ALLOWED_FORMATS contains unsupported format "${f}" (supported: ${[...KNOWN_FORMATS].join(', ')})`);
    }
  }
  if (allowedFormats.size === 0) {
    throw new Error('ALLOWED_FORMATS must contain at least one format');
  }

  return {
    port: intVar(env, 'PORT', 3000, 1, 65535),
    basePath,
    strapiUrl,
    allowedPathPrefixes,
    allowedFormats,
    maxWidth: intVar(env, 'MAX_WIDTH', 4000, 1, 20000),
    maxHeight: intVar(env, 'MAX_HEIGHT', 4000, 1, 20000),
    defaultQuality: intVar(env, 'DEFAULT_QUALITY', 80, 1, 100),
    defaultAvifQuality: intVar(env, 'DEFAULT_AVIF_QUALITY', 55, 1, 100),
    cacheMaxAge: intVar(env, 'CACHE_MAX_AGE', 31536000, 0, 31536000),
    cacheImmutable: boolVar(env, 'CACHE_IMMUTABLE', true),
    fetchTimeoutMs: intVar(env, 'FETCH_TIMEOUT_MS', 10000, 100, 120000),
    maxSourceBytes: intVar(env, 'MAX_SOURCE_BYTES', 26214400, 1024, 1073741824),
    maxInputPixels: intVar(env, 'MAX_INPUT_PIXELS', 100000000, 1, 1000000000),
    transformTimeoutSeconds: Math.max(1, Math.ceil(intVar(env, 'TRANSFORM_TIMEOUT_MS', 15000, 1000, 120000) / 1000)),
    sharpConcurrency: intVar(env, 'SHARP_CONCURRENCY', 0, 0, 1024),
    keepAliveTimeoutMs: intVar(env, 'KEEP_ALIVE_TIMEOUT_MS', 75000, 1000, 600000),
    maxConcurrentTransforms: intVar(env, 'MAX_CONCURRENT_TRANSFORMS', 4, 1, 256),
    maxTransformQueue: intVar(env, 'MAX_TRANSFORM_QUEUE', 20, 0, 10000),
    errorCacheMaxAge: intVar(env, 'ERROR_CACHE_MAX_AGE', 60, 0, 86400),
    transformsEnabled: boolVar(env, 'IMAGE_TRANSFORMS', false),
  };
}
