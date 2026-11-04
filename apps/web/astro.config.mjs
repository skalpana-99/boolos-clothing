import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Automatically load local .env if present and not already in environment
for (const p of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')]) {
  if (existsSync(p) && typeof process.loadEnvFile === 'function') {
    try { process.loadEnvFile(p); } catch {}
  }
}

// The site runs as a Node server: shop pages (cart, checkout, account) need the server, and content is
// read from Strapi at request time with a short cache.
const site = new URL(process.env.SITE_ORIGIN || 'http://127.0.0.1:4321');

export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  site: site.origin,
  // The sitemap is a server route (src/pages/sitemap.xml.ts) so it lists products from the ERP side.
  server: { host: process.env.HOST || '127.0.0.1', port: Number(process.env.PORT || 4321) },
  security: {
    // Refuse form posts from other sites (CSRF protection).
    checkOrigin: true,
    // Only trust Host / X-Forwarded-* headers for the site's own address.
    allowedDomains: [{ protocol: site.protocol.replace(':', ''), hostname: site.hostname, ...(site.port ? { port: site.port } : {}) }],
  },
  devToolbar: { enabled: false },
});
