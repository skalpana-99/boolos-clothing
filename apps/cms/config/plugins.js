module.exports = ({ env }) => ({
  // Google PageSpeed Insights scores in the admin (Site speed). Settings: SITE_SPEED_MODE, PSI_API_KEY.
  'site-speed': { enabled: true, resolve: './src/plugins/site-speed' },
  'users-permissions': {
    config: { jwtSecret: env('JWT_SECRET') },
  },
});
