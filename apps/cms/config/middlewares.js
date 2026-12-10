// The admin shows the shop's product photos in the product picker and uploads from the bucket, so both may serve images.
module.exports = ({ env }) => {
  const shop = env('SHOP_PUBLIC_URL', env('SITE_ORIGIN', ''));
  // Uploads in the Railway bucket are shown through signed links on the bucket's host (or a sub-domain of it).
  const bucket = env('S3_ENDPOINT', '') ? new URL(env('S3_ENDPOINT')) : null;
  // Browser origins allowed to call the API from another site. None by default: the website calls the CMS from its
  // server, and the admin is on this same origin (as in the company template).
  const corsOrigins = env('CORS_ORIGINS', '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => new URL(s).origin);
  const bucketHosts = bucket ? [bucket.origin, `${bucket.protocol}//*.${bucket.host}`] : [];
  return [
    'global::noindex', // first, so its header wraps every answer, static files included
    'strapi::logger',
    'strapi::errors',
    {
      name: 'strapi::security',
      config: {
        contentSecurityPolicy: {
          useDefaults: true,
          directives: {
            'img-src': ["'self'", 'data:', 'blob:', 'market-assets.strapi.io', ...(shop ? [new URL(shop).origin] : []), ...bucketHosts],
            'media-src': ["'self'", 'data:', 'blob:', ...bucketHosts],
            // The Preview panel shows the shop's draft page in a frame.
            'frame-src': ["'self'", ...(shop ? [new URL(shop).origin] : [])],
          },
        },
      },
    },
    { name: 'strapi::cors', config: { origin: corsOrigins, credentials: false, methods: ['GET', 'HEAD', 'OPTIONS'] } },
    // No 'strapi::poweredBy' (as in the company template): it re-adds the X-Powered-By: Strapi header that
    // strapi::security just removed, telling attackers what to aim at.
    'strapi::query',
    'strapi::body',
    'global::upload-content-check', // after body, which saves the uploaded files it looks into
    'strapi::session',
    'strapi::favicon',
    'strapi::public',
  ];
};
