// The admin shows the shop's product photos in the product picker, so the shop's public address may serve images.
module.exports = ({ env }) => {
  const shop = env('SHOP_PUBLIC_URL', env('SITE_ORIGIN', ''));
  return [
    'global::noindex', // first, so its header wraps every answer, static files included
    'strapi::logger',
    'strapi::errors',
    {
      name: 'strapi::security',
      config: {
        contentSecurityPolicy: {
          useDefaults: true,
          directives: { 'img-src': ["'self'", 'data:', 'blob:', 'market-assets.strapi.io', ...(shop ? [new URL(shop).origin] : [])] },
        },
      },
    },
    'strapi::cors',
    'strapi::poweredBy',
    'strapi::query',
    'strapi::body',
    'strapi::session',
    'strapi::favicon',
    'strapi::public',
  ];
};
