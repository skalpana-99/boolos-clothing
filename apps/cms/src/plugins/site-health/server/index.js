'use strict';

/*
 * The Site health plugin's server side: one admin route that runs the checks (checks.js), for roles with
 * plugin::site-health.read (super admins by default).
 */
const { runChecks } = require('./checks');

const READ = 'plugin::site-health.read';

module.exports = {
  async bootstrap() {
    await strapi.service('admin::permission').actionProvider.registerMany([
      { section: 'plugins', displayName: 'See site health', uid: 'read', pluginName: 'site-health' },
    ]);
  },
  controllers: {
    health: {
      async checks(ctx) {
        const email = strapi.config.get('plugin::email') ?? {};
        const checks = await runChecks({
          env: process.env,
          db: strapi.db.connection,
          upload: strapi.plugin('upload').provider,
          // nodemailer with jsonTransport only writes emails to the log (no RESEND_API_KEY yet): not set up.
          emailProvider: email.config?.providerOptions?.jsonTransport ? null : email.config?.provider ?? email.provider ?? 'sendmail',
          fetchFn: fetch,
        });
        ctx.set('Cache-Control', 'no-store');
        ctx.body = { ranAt: new Date().toISOString(), checks };
      },
    },
  },
  routes: {
    admin: {
      type: 'admin',
      routes: [
        { method: 'GET', path: '/checks', handler: 'health.checks', config: { policies: ['admin::isAuthenticatedAdmin', { name: 'admin::hasPermissions', config: { actions: [READ] } }] } },
      ],
    },
  },
};
