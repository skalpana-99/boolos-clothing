const { factories } = require('@strapi/strapi');

// The website only reads (find); editors work through the admin, which doesn't use these routes.
module.exports = factories.createCoreRouter('api::collection-setting.collection-setting', { only: ['find'] });
