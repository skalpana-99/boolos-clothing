module.exports = ({ env }) => ({
  host: env('HOST', '0.0.0.0'),
  port: env.int('PORT', 1337),
  // The public address of this CMS (Railway sets it per environment), so the links Strapi makes don't come from the
  // request's Host header.
  url: env('PUBLIC_URL', ''),
  // Always behind Railway's edge proxy (and later Cloudflare). Strapi 5 reads only `proxy.koa`; the old `proxy: true`
  // was ignored, so every visitor shared the edge's address and anyone could trip the admin login limit (email + IP)
  // and lock an admin out. As in the company template (d711097), the address comes from X-Real-IP, which Railway's edge
  // overwrites (with Cloudflare's CF-Connecting-IP when Cloudflare is in front), never X-Forwarded-For, whose order and
  // hop count Railway does not document. Without the header (locally) Koa uses the connection's address.
  proxy: { koa: true, ipHeader: 'X-Real-IP', maxIpsCount: 1 },
  app: { keys: env.array('APP_KEYS') },
  webhooks: { populateRelations: false },
  // No calls home: update checks off (telemetry is off in package.json and STRAPI_TELEMETRY_DISABLED).
  logger: { updates: { enabled: false }, startup: { enabled: true } },
});
