/* The Site speed plugin's admin side: one side-menu link, shown to roles with plugin::site-speed.read. */

const SpeedIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M4 18a8 8 0 1 1 16 0" />
    <path d="M12 18l4-6" />
  </svg>
);

export default {
  register(app) {
    app.addMenuLink({
      to: 'plugins/site-speed',
      icon: SpeedIcon,
      intlLabel: { id: 'site-speed.plugin.name', defaultMessage: 'Site speed' },
      permissions: [{ action: 'plugin::site-speed.read', subject: null }],
      Component: () => import('./SiteSpeedPage.jsx'),
    });
    app.registerPlugin({ id: 'site-speed', name: 'site-speed' });
  },
};
