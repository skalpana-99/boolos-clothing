'use strict';

module.exports = {
  routes: [{ method: 'GET', path: '/shop-products', handler: 'shop-products.list', config: { auth: false } }],
};
