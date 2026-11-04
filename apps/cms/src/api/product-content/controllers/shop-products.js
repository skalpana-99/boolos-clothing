'use strict';

const { shopProducts } = require('../../../shop-products');

/** GET /api/shop-products: the picker's list. Product names and photos are public on the shop already. */
module.exports = {
  async list(ctx) {
    try {
      ctx.body = { products: await shopProducts() };
    } catch (err) {
      strapi.log.warn(`[shop-products] ${err.message}`);
      ctx.status = 502;
      ctx.body = { error: 'The shop could not be reached. Try again in a minute.' };
    }
  },
};
