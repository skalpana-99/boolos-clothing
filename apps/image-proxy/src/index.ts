import type { Server } from 'node:http';
import { serve } from '@hono/node-server';
import sharp from 'sharp';
import { loadConfig, type Config } from './config.js';
import { createApp } from './server.js';

let cfg: Config;
try {
  cfg = loadConfig();
} catch (err) {
  console.error(`Configuration error: ${(err as Error).message}`);
  process.exit(1);
}

// Disable libvips' operation cache: this proxy rarely processes the same image
// twice in-process (Cloudflare dedupes repeats), so the cache only retains
// decoded bitmaps in RAM for no benefit.
sharp.cache(false);
if (cfg.sharpConcurrency > 0) {
  sharp.concurrency(cfg.sharpConcurrency);
}

const app = createApp(cfg);

const server = serve({ fetch: app.fetch, port: cfg.port }, (info) => {
  console.log(`image-proxy listening on :${info.port}`);
  console.log(`  route:            ${cfg.basePath || ''}/*`);
  console.log(`  upstream origin:  ${cfg.strapiUrl.origin}`);
  console.log(`  allowed prefixes: ${cfg.allowedPathPrefixes.join(', ')}`);
  console.log(`  allowed formats:  ${[...cfg.allowedFormats].join(', ')}`);
  console.log(`  sharp:            ${sharp.versions.sharp} (libvips ${sharp.versions.vips})`);
});

// Keep idle keep-alive connections open longer than a fronting proxy's reuse
// window (Railway/Cloudflare), so the proxy never reuses a socket Node is
// closing — the classic source of sporadic edge 502s under trickle traffic.
const httpServer = server as Server;
httpServer.keepAliveTimeout = cfg.keepAliveTimeoutMs;
httpServer.headersTimeout = cfg.keepAliveTimeoutMs + 1000;

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    console.log(`received ${signal}, shutting down`);
    server.close(() => process.exit(0));
    // force-exit if in-flight requests keep the server open too long
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}
