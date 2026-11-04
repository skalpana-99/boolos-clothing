/**
 * Admin customisation (admin bundle only: no schema, database or API effect): registers the "product" custom field,
 * the Product story's product picker. A shop's own admin branding goes here too (Comfort Outlet's app.jsx has one).
 */

export default {
  config: {
    locales: [],
    tutorials: false,
    notifications: { releases: false },
  },
  register(app) {
    app.customFields.register({
      name: 'product',
      type: 'string',
      intlLabel: { id: 'sc.product.label', defaultMessage: 'Product' },
      intlDescription: { id: 'sc.product.description', defaultMessage: 'The shop product this story belongs to' },
      components: { Input: async () => import('./components/ProductPicker.jsx') },
    });
  },
  bootstrap() {},
};
