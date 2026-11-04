'use strict';

/*
 * The Site speed plugin's server side: its tables, permissions, schedule, admin routes and the report page.
 * The checker itself is in site-speed.js.
 */
const crypto = require('node:crypto');
const speed = require('./site-speed');
const { reportCsp, renderLighthouseReport } = require('./report-page');

const READ = 'plugin::site-speed.read';
const RUN = 'plugin::site-speed.run';
const guard = (action) => ({ policies: ['admin::isAuthenticatedAdmin', { name: 'admin::hasPermissions', config: { actions: [action] } }] });

const db = () => strapi.db.connection;
const store = () => strapi.store({ type: 'plugin', name: 'site-speed' });
/** The plugin's settings: the pages ticked for the daily (scheduled) check. */
const getSettings = async () => ({ pages: speed.cleanPages((await store().get({ key: 'settings' }))?.pages) });

let timer;

/* Every 15 minutes: is a scheduled check due? Runs on every CMS instance; the advisory lock lets only one check. */
function startScheduler() {
  const c = speed.config();
  if (c.mode !== 'on' || !c.key) {
    strapi.log.info(`[site speed] scheduled checks off (${c.mode !== 'on' ? 'SITE_SPEED_MODE is not on' : 'no PSI_API_KEY'})`);
    return;
  }
  const tick = async () => {
    try {
      const { pages } = await getSettings();
      if (pages.length && (await speed.scheduledRunDue(db(), c.intervalHours))) await speed.runSiteSpeed(db(), 'scheduled', pages, { log: strapi.log });
    } catch (err) {
      strapi.log.error(`[site speed] scheduler: ${speed.redactKey(String(err))}`);
    }
  };
  setTimeout(tick, 60_000).unref();
  timer = setInterval(tick, 15 * 60 * 1000);
  timer.unref();
}

const controllers = {
  speed: {
    /** Everything the admin page shows. */
    async overview(ctx) {
      const c = speed.config();
      ctx.body = {
        rows: await speed.listRuns(db()),
        mode: c.mode,
        intervalHours: c.intervalHours,
        hasKey: Boolean(c.key),
        running: speed.speedState.running,
        refusal: speed.runNowRefusal(c),
        messages: speed.REFUSAL_MESSAGES,
        settings: await getSettings(),
      };
    },

    /** The shop's pages, from its sitemap. */
    async pages(ctx) {
      ctx.body = await speed.sitemapPages();
    },

    async saveSettings(ctx) {
      const pages = speed.cleanPages(ctx.request.body?.pages);
      await store().set({ key: 'settings', value: { pages } });
      strapi.log.info(`[site speed] daily pages set to ${pages.length} page(s) by admin user ${ctx.state.user?.id}`);
      ctx.body = { pages };
    },

    /** "Run now" for the pages chosen in the dialog. */
    async run(ctx) {
      const pages = speed.cleanPages(ctx.request.body?.pages);
      const refused = speed.runNowRefusal(speed.config(), pages);
      if (refused) {
        ctx.status = 409;
        ctx.body = { refusal: refused, message: speed.REFUSAL_MESSAGES[refused] };
        return;
      }
      speed.startManualRun(db(), pages, { log: strapi.log });
      strapi.log.info(`[site speed] check of ${pages.length} page(s) started by admin user ${ctx.state.user?.id}`);
      ctx.status = 202;
      ctx.body = { started: true, pages: pages.length };
    },

    /** A one-time link (60 s) to a run's full report, for a new browser tab. */
    async reportToken(ctx) {
      if (!(await speed.hasReport(db(), ctx.params.id))) return ctx.notFound('No full report was kept for this run.');
      ctx.body = { path: `/site-speed/report/${speed.issueReportToken(ctx.params.id)}` };
    },

    /** The report page itself: no admin login (the token is the proof), and its own strict policy. */
    async report(ctx) {
      const runId = speed.useReportToken(ctx.params.token);
      const saved = runId && (await speed.loadReport(db(), runId));
      ctx.set('Cache-Control', 'no-store');
      if (!saved) {
        ctx.status = 404;
        ctx.type = 'text/plain; charset=utf-8';
        ctx.body = 'This report link has expired or was already used. Open the report again from Site speed.';
        return;
      }
      const nonce = crypto.randomBytes(18).toString('base64');
      // Replaces the CSP strapi::security set earlier in the chain (that one would block the viewer's scripts).
      ctx.set('Content-Security-Policy', reportCsp(nonce));
      ctx.type = 'text/html; charset=utf-8';
      ctx.body = renderLighthouseReport(saved, nonce);
    },
  },
};

const routes = {
  admin: {
    type: 'admin',
    routes: [
      { method: 'GET', path: '/overview', handler: 'speed.overview', config: guard(READ) },
      { method: 'GET', path: '/pages', handler: 'speed.pages', config: guard(READ) },
      { method: 'PUT', path: '/settings', handler: 'speed.saveSettings', config: guard(RUN) },
      { method: 'POST', path: '/run', handler: 'speed.run', config: guard(RUN) },
      { method: 'POST', path: '/reports/:id/token', handler: 'speed.reportToken', config: guard(READ) },
      { method: 'GET', path: '/report/:token', handler: 'speed.report', config: { auth: false } },
    ],
  },
};

module.exports = {
  async bootstrap() {
    await speed.createTables(db());
    // Super Admin gets these by itself; other roles get them ticked in Settings > Roles.
    await strapi.service('admin::permission').actionProvider.registerMany([
      { section: 'plugins', displayName: 'See site speed results', uid: 'read', pluginName: 'site-speed' },
      { section: 'plugins', displayName: 'Run checks and choose the daily pages', uid: 'run', pluginName: 'site-speed' },
    ]);
    if (process.env.NODE_ENV !== 'test') startScheduler();
  },
  destroy() {
    clearInterval(timer);
    timer = undefined;
  },
  controllers,
  routes,
};
