'use strict';

/** Admin entry: one menu link, one page. JSX-free on purpose. */
import * as React from 'react';

const h = React.createElement;

/** Hand-rolled clock-with-list icon — no dependency on @strapi/icons naming. */
const ActivityIcon = () =>
  h(
    'svg',
    { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
    h('path', {
      d: 'M12 7v5l3 2M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9Z',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    }),
  );

export default {
  register(app) {
    app.addMenuLink({
      to: '/plugins/activity-log',
      icon: ActivityIcon,
      intlLabel: { id: 'activity-log.name', defaultMessage: 'Activity log' },
      Component: () => import('./admin/page.js'),
      // Mirrors the server routes' RBAC action — roles without the grant
      // see neither the menu item nor the page.
      permissions: [{ action: 'plugin::activity-log.read', subject: null }],
    });
    app.registerPlugin({ id: 'activity-log', name: 'activity-log' });
  },
  bootstrap() {},
};
