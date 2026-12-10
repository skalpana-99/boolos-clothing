/* The Site health plugin's admin side: one side-menu link, shown to roles with plugin::site-health.read. */

const HealthIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 12h4l3 7 4-14 3 7h4" />
  </svg>
);

export default {
  register(app) {
    app.addMenuLink({
      to: 'plugins/site-health',
      icon: HealthIcon,
      intlLabel: { id: 'site-health.plugin.name', defaultMessage: 'Site health' },
      permissions: [{ action: 'plugin::site-health.read', subject: null }],
      Component: () => import('./SiteHealthPage.jsx'),
    });
    app.registerPlugin({ id: 'site-health', name: 'site-health' });
  },
};
