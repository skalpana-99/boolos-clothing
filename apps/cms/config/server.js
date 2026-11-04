module.exports = ({ env }) => ({
  host: env('HOST', '0.0.0.0'),
  port: env.int('PORT', 1337),
  // The public address of this CMS (Railway sets it per environment). Needed behind a proxy.
  url: env('PUBLIC_URL', ''),
  proxy: env.bool('IS_PROXIED', false),
  app: { keys: env.array('APP_KEYS') },
  webhooks: { populateRelations: false },
  // No calls home: update checks off (telemetry is off in package.json and STRAPI_TELEMETRY_DISABLED).
  logger: { updates: { enabled: false }, startup: { enabled: true } },
});
