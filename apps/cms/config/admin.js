const { previewConfig, previewKey } = require('../src/preview');

// Shop address for each content type with a Preview button (src/preview says how the links are signed).
const PREVIEW_ROUTES = {
  'api::page.page': (doc) => (doc.slug === 'home' ? '/' : doc.slug && `/pages/${doc.slug}`),
  'api::policy.policy': (doc) => doc.slug && `/policies/${doc.slug}`,
};

module.exports = ({ env }) => ({
  auth: { secret: env('ADMIN_JWT_SECRET') },
  apiToken: { salt: env('API_TOKEN_SALT') },
  transfer: { token: { salt: env('TRANSFER_TOKEN_SALT') } },
  secrets: { encryptionKey: env('ENCRYPTION_KEY') },
  // Never open a browser by itself (it runs in Docker and on Railway).
  autoOpen: false,
  flags: { nps: false, promoteEE: false },
  preview: previewConfig({ shopUrl: env('SHOP_PUBLIC_URL', env('SITE_ORIGIN', '')), secret: previewKey(env('CMS_REFRESH_SECRET', '')), routes: PREVIEW_ROUTES }),
});
