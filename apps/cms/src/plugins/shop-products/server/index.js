'use strict';

/*
 * GET /shop-products/list (an admin route): the shop's products, collections and categories for the pickers. Only a
 * signed-in admin can read it (admin::isAuthenticatedAdmin); the public gets nothing (there is no /api route). The CMS
 * itself reads the same list in code (src/shop-products.js) when a story is saved.
 */
const { shopCatalogue } = require('../../../shop-products');

const controllers = {
  products: {
    async list(ctx) {
      try {
        ctx.body = await shopCatalogue();
      } catch (err) {
        strapi.log.warn(`[shop-products] ${err.message}`);
        ctx.status = 502;
        ctx.body = { error: 'The shop could not be reached. Try again in a minute.' };
      }
    },
  },
};

const routes = {
  admin: {
    type: 'admin',
    routes: [{ method: 'GET', path: '/list', handler: 'products.list', config: { policies: ['admin::isAuthenticatedAdmin'] } }],
  },
};

module.exports = { controllers, routes };
