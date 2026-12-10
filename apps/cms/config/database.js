// Strapi always uses Postgres here (locally in Docker, on Railway its Postgres service).
// DATABASE_URL wins when set (Railway gives one); otherwise the separate DATABASE_* parts are used.
// Encryption (as in the company template): on, and the certificate checked, for any database reached over a network.
// Off for this PC and for Railway's private network (*.railway.internal), which never leaves Railway; DATABASE_SSL
// overrides either way. A provider with a self-signed certificate needs DATABASE_SSL_REJECT_UNAUTHORIZED=false.
const privateHost = (url) => {
  try { return /^(localhost|127\.0\.0\.1|\[::1\]|db|.*\.railway\.internal)$/.test(new URL(url).hostname); } catch { return false; }
};

module.exports = ({ env }) => ({
  connection: {
    client: 'postgres',
    connection: env('DATABASE_URL')
      ? {
          connectionString: env('DATABASE_URL'),
          ssl: env.bool('DATABASE_SSL', !privateHost(env('DATABASE_URL'))) && { rejectUnauthorized: env.bool('DATABASE_SSL_REJECT_UNAUTHORIZED', true) },
          // Long first starts get their idle connection cut without keepalive ("Connection terminated unexpectedly").
          keepAlive: true,
          keepAliveInitialDelayMillis: 10000,
        }
      : {
          host: env('DATABASE_HOST', '127.0.0.1'),
          port: env.int('DATABASE_PORT', 5432),
          database: env('DATABASE_NAME', 'cms'),
          user: env('DATABASE_USERNAME', 'cms'),
          password: env('DATABASE_PASSWORD'),
          schema: env('DATABASE_SCHEMA', 'public'),
          ssl: false,
        },
    pool: { min: env.int('DATABASE_POOL_MIN', 0), max: env.int('DATABASE_POOL_MAX', 10) },
    acquireConnectionTimeout: env.int('DATABASE_CONNECTION_TIMEOUT', 60000),
  },
});
