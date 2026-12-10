'use strict';

/*
 * Site speed (src/plugins/site-speed): PageSpeed results parsed, stored, pruned, guarded and shown. Never calls
 * Google: every fetch is handed in. The database tests use the local Postgres (docker compose service "db", on
 * 127.0.0.1:55435, password from DATABASE_PASSWORD) in their own schema, dropped afterwards, and are skipped when it
 * can't be reached.
 */
const assert = require('node:assert/strict');
const { test, describe, before, after } = require('node:test');
const knex = require('knex');

process.env.NODE_ENV = 'test';
const speed = require('../src/plugins/site-speed/server/site-speed');
const { scriptJson, reportCsp, renderLighthouseReport } = require('../src/plugins/site-speed/server/report-page');
const { band, rate, vitalGroups } = require('../src/plugins/site-speed/admin/ratings.mjs');

const DEMO = 'https://www.example.com/';
const TEST_URL = 'https://speed-test.example/';

/** A small Lighthouse result shaped like PageSpeed's. */
function lhr(formFactor = 'mobile', perf = 0.96) {
  return {
    requestedUrl: DEMO,
    fetchTime: '2026-10-10T04:20:47.511Z',
    lighthouseVersion: '13.5.0',
    configSettings: { formFactor },
    categories: {
      performance: { score: perf, auditRefs: [{ id: 'largest-contentful-paint', group: 'metrics' }, { id: 'render-blocking', group: 'diagnostics' }] },
      accessibility: { score: 0.97, auditRefs: [{ id: 'color-contrast' }] },
      'best-practices': { score: 1, auditRefs: [] },
      seo: { score: 0.69, auditRefs: [{ id: 'is-crawlable' }] },
    },
    audits: {
      'first-contentful-paint': { id: 'first-contentful-paint', score: 0.9, numericValue: 1712.4 },
      'largest-contentful-paint': { id: 'largest-contentful-paint', score: 0.5, numericValue: 2612.7, scoreDisplayMode: 'numeric' },
      'total-blocking-time': { id: 'total-blocking-time', score: 1, numericValue: 0 },
      'cumulative-layout-shift': { id: 'cumulative-layout-shift', score: 1, numericValue: 0.00234 },
      'speed-index': { id: 'speed-index', score: 1, numericValue: 1700 },
      'server-response-time': { id: 'server-response-time', score: 1, numericValue: 24 },
      'color-contrast': { id: 'color-contrast', title: 'Contrast', score: 0, scoreDisplayMode: 'binary' },
      'is-crawlable': { id: 'is-crawlable', title: 'Page is blocked from indexing', score: 0, scoreDisplayMode: 'binary' },
      'render-blocking': { id: 'render-blocking', title: 'Render blocking', score: 0.5, displayValue: '300 ms', scoreDisplayMode: 'metricSavings' },
      'notes': { id: 'notes', title: 'Info', score: 0, scoreDisplayMode: 'informative' },
    },
  };
}
const mobileLhr = lhr('mobile', 0.96);
const desktopLhr = lhr('desktop', 1);
const ON = { SITE_SPEED_MODE: 'on', PSI_API_KEY: 'AIzaFAKE-run-key' };
const answer = (body, status = 200) => new Response(JSON.stringify(body), { status });

describe('parsing a PageSpeed result', () => {
  test('scores, lab metrics, failed audits, report link', () => {
    const r = speed.parsePsi(mobileLhr);
    assert.equal(r.url, DEMO);
    assert.equal(r.strategy, 'mobile');
    assert.deepEqual([r.performance, r.accessibility, r.bestPractices, r.seo], [96, 97, 100, 69]);
    assert.deepEqual([r.fcpMs, r.lcpMs, r.cls, r.ttfbMs], [1712, 2613, 0.0023, 24]);
    assert.equal(r.fieldData, null);
    assert.equal(r.lighthouseVersion, '13.5.0');
    assert.equal(r.fetchedAt, '2026-10-10T04:20:47.511Z');
    const ids = r.failedAudits.map((a) => a.id);
    assert.deepEqual(ids.sort(), ['color-contrast', 'is-crawlable', 'render-blocking']); // not metrics, not informative
    assert.equal(r.failedAudits.find((a) => a.id === 'color-contrast').category, 'accessibility');
    assert.equal(r.reportUrl, `https://pagespeed.web.dev/analysis?url=${encodeURIComponent(DEMO)}&form_factor=mobile`);
  });

  test('reads the device from the run itself', () => {
    const r = speed.parsePsi(desktopLhr, 'mobile');
    assert.equal(r.strategy, 'desktop');
    assert.equal(r.performance, 100);
  });

  test('takes real-visitor data for the page when Google has it (CLS comes multiplied by 100)', () => {
    const r = speed.parsePsi({
      lighthouseResult: mobileLhr,
      loadingExperience: {
        overall_category: 'AVERAGE',
        metrics: {
          LARGEST_CONTENTFUL_PAINT_MS: { percentile: 2900, category: 'AVERAGE' },
          INTERACTION_TO_NEXT_PAINT: { percentile: 150, category: 'FAST' },
          CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 5, category: 'FAST' },
        },
      },
    });
    assert.deepEqual(r.fieldData, {
      scope: 'page',
      overall: 'AVERAGE',
      metrics: { lcp: { percentile: 2900, category: 'AVERAGE' }, inp: { percentile: 150, category: 'FAST' }, cls: { percentile: 0.05, category: 'FAST' } },
    });
  });

  test('falls back to the whole site when the page has too little data', () => {
    const r = speed.parsePsi({
      lighthouseResult: mobileLhr,
      loadingExperience: { origin_fallback: true, metrics: { LARGEST_CONTENTFUL_PAINT_MS: { percentile: 1, category: 'FAST' } } },
      originLoadingExperience: { overall_category: 'FAST', metrics: { LARGEST_CONTENTFUL_PAINT_MS: { percentile: 2100, category: 'FAST' } } },
    });
    assert.equal(r.fieldData.scope, 'origin');
    assert.equal(r.fieldData.metrics.lcp.percentile, 2100);
  });

  test('refuses something that is not a PageSpeed result', () => {
    assert.throws(() => speed.parsePsi({ error: { message: 'x' } }), /Not a PageSpeed result/);
  });
});

describe('the API key never leaks', () => {
  test('is removed from addresses and messages', () => {
    const key = 'AIzaFAKE-key_123';
    assert.ok(!speed.redactKey(`GET ${speed.PSI_ENDPOINT}?url=x&key=${key}&strategy=mobile`, key).includes(key));
    assert.equal(speed.redactKey(`bad key ${key} given`, key), 'bad key REDACTED given');
    assert.equal(speed.redactKey('...?key=other-value&x=1', undefined), '...?key=REDACTED&x=1');
  });

  test('is not in the error when Google refuses the call, and the call asks for all four categories', async () => {
    const key = 'AIzaFAKE-key_456';
    let asked = '';
    const fetchImpl = async (u) => {
      asked = u;
      return answer({ error: { message: `API key not valid: ${key}` } }, 400);
    };
    const err = await speed.fetchPsi(DEMO, 'mobile', key, { fetchImpl }).catch((e) => e);
    assert.match(err.message, /^PageSpeed answered 400/);
    assert.ok(!err.message.includes(key));
    const q = new URL(asked).searchParams;
    assert.deepEqual(q.getAll('category'), ['performance', 'accessibility', 'best-practices', 'seo']);
    assert.equal(q.get('strategy'), 'mobile');
    assert.equal(q.get('url'), DEMO);
  });

  test('a timeout reads as a timeout', async () => {
    const fetchImpl = async () => { throw new DOMException('aborted', 'TimeoutError'); };
    await assert.rejects(speed.fetchPsi(DEMO, 'desktop', 'k', { fetchImpl }), { message: 'PageSpeed did not answer within the time limit.' });
  });
});

describe('settings and "Run now" guards', () => {
  const on = speed.config(ON);
  const idle = { running: false, lastManualAt: null };

  test('off unless mode is on and a key is set; interval defaults to 24', () => {
    assert.deepEqual(speed.config({}), { mode: 'off', intervalHours: 24, key: undefined });
    assert.equal(speed.config({ ...ON, SITE_SPEED_INTERVAL_HOURS: '6' }).intervalHours, 6);
    assert.equal(speed.config({ SITE_SPEED_INTERVAL_HOURS: 'x' }).intervalHours, 24);
  });

  test('needs the switch, a key and chosen pages', () => {
    assert.equal(speed.runNowRefusal(speed.config({ ...ON, SITE_SPEED_MODE: 'off' }), [DEMO], idle), 'off');
    assert.equal(speed.runNowRefusal(speed.config({ SITE_SPEED_MODE: 'on' }), [DEMO], idle), 'nokey');
    assert.equal(speed.runNowRefusal(on, [], idle), 'nourls');
    assert.equal(speed.REFUSAL_MESSAGES.nourls, 'No pages chosen.');
    assert.equal(speed.runNowRefusal(on, [DEMO], idle), null);
    assert.equal(speed.runNowRefusal(on, undefined, idle), null); // before pages are chosen
  });

  test('refuses while a check runs and for two minutes after a manual one', () => {
    const now = 1_000_000_000;
    assert.equal(speed.runNowRefusal(on, [DEMO], { running: true, lastManualAt: null }, now), 'running');
    assert.equal(speed.runNowRefusal(on, [DEMO], { running: false, lastManualAt: now - 60_000 }, now), 'recent');
    assert.equal(speed.runNowRefusal(on, [DEMO], { running: false, lastManualAt: now - 121_000 }, now), null);
  });

  test('page lists from the admin keep only web addresses, once each', () => {
    assert.deepEqual(speed.cleanPages(['https://a.example', 'https://a.example/#x', 'javascript:alert(1)', 'nope', 5, 'http://b.example/p']), ['https://a.example/', 'http://b.example/p']);
    assert.deepEqual(speed.cleanPages('https://a.example/'), []);
  });
});

describe("the shop's pages come from its sitemap", () => {
  const env = { WEB_REFRESH_URL: 'http://shop.test:4351/api/cms/refresh', CMS_REFRESH_SECRET: 'local-secret' };

  test('reads the <loc> addresses from the website, with the CMS secret', async () => {
    const asked = [];
    const fetchImpl = async (u, init) => {
      asked.push([u, init.headers['x-cms-secret']]);
      return new Response('<?xml version="1.0"?><urlset><url><loc>https://shop.example/</loc></url>\n<url><loc> https://shop.example/products/a?x=1&amp;y=2 </loc></url></urlset>');
    };
    const { pages, problem } = await speed.sitemapPages(env, fetchImpl);
    assert.equal(problem, null);
    assert.deepEqual(pages, ['https://shop.example/', 'https://shop.example/products/a?x=1&y=2']);
    assert.deepEqual(asked, [['http://shop.test:4351/sitemap.xml', 'local-secret']]);
  });

  test('follows a sitemap index one level, from the same website', async () => {
    const fetchImpl = async (u) => new Response(u.endsWith('/sitemap.xml')
      ? '<sitemapindex><sitemap><loc>https://shop.example/sitemap-1.xml</loc></sitemap></sitemapindex>'
      : '<urlset><url><loc>https://shop.example/a</loc></url></urlset>');
    assert.deepEqual((await speed.sitemapPages(env, fetchImpl)).pages, ['https://shop.example/a']);
  });

  test('an unreachable or refusing website gives a message and no pages', async () => {
    const refused = await speed.sitemapPages(env, async () => new Response('no', { status: 403 }));
    assert.deepEqual(refused.pages, []);
    assert.match(refused.problem, /answered 403/);
    const down = await speed.sitemapPages(env, async () => { throw new Error('connect ECONNREFUSED'); });
    assert.match(down.problem, /ECONNREFUSED/);
    assert.match((await speed.sitemapPages({})).problem, /WEB_REFRESH_URL/);
  });
});

describe('listing runs inside Strapi', () => {
  test('jsonb that Strapi hands back as text is parsed, so the page gets lists (the "n.map is not a function" bug)', async () => {
    const row = { id: 7, cls: '0.1', field_data: '{"scope":"page","overall":"FAST","metrics":{}}', failed_audits: '[{"id":"a","title":"A","score":0.5}]' };
    const fakeDb = { raw: async () => ({ rows: [row, { ...row, id: 8, field_data: null, failed_audits: null }] }) };
    const [one, two] = await speed.listRuns(fakeDb);
    assert.ok(Array.isArray(one.failed_audits) && one.failed_audits[0].id === 'a');
    assert.equal(one.field_data.scope, 'page');
    assert.equal(one.cls, 0.1);
    assert.deepEqual(two.failed_audits, []);
    assert.equal(two.field_data, null);
  });
});

describe('report viewer', () => {
  test('report data cannot close its script tag', () => {
    const out = scriptJson({ a: '</script><script>alert(1)</script>', b: String.fromCharCode(0x2028) });
    assert.ok(!out.includes('<'));
    assert.deepEqual(JSON.parse(out), { a: '</script><script>alert(1)</script>', b: String.fromCharCode(0x2028) });
  });

  test('scripts by nonce only, and only its own two', () => {
    const csp = reportCsp('abc');
    assert.match(csp, /script-src 'nonce-abc';/);
    assert.ok(!csp.includes('unsafe-eval'));
    assert.match(csp, /frame-ancestors 'none'/);
    const html = renderLighthouseReport({ url: DEMO, strategy: 'mobile', fetchedAt: new Date('2026-10-10T04:20:47Z'), lhr: mobileLhr }, 'abc');
    assert.equal(html.match(/<script/g).length, 2);
    assert.equal(html.match(/<script nonce="abc">/g).length, 2);
    assert.ok(html.includes('__initLighthouseReport__();'));
    assert.ok(html.includes('<title>Mobile · 2026-10-10 04:20 UTC · https://www.example.com/</title>'));
  });

  test('report links are single use and last 60 seconds', () => {
    const t = speed.issueReportToken('7', 1000);
    assert.ok(t.length >= 40);
    assert.equal(speed.useReportToken(t, 2000), '7');
    assert.equal(speed.useReportToken(t, 2000), null);
    const late = speed.issueReportToken('8', 1000);
    assert.equal(speed.useReportToken(late, 61_001), null);
    assert.equal(speed.useReportToken('made-up'), null);
  });
});

describe('page helpers', () => {
  test('Lighthouse colour bands and Google thresholds', () => {
    assert.deepEqual([band(49), band(50), band(89), band(90)], ['bad', 'mid', 'mid', 'good']);
    assert.deepEqual([rate('lcp', 2500), rate('lcp', 2600), rate('lcp', 4100)], ['good', 'ni', 'poor']);
    assert.deepEqual([rate('inp', 200), rate('cls', 0.1), rate('cls', 0.26)], ['good', 'good', 'poor']);
  });

  test('vitals from real visitors when present, otherwise the lab, and says which', () => {
    const row = { lcp_ms: 2600, tbt_ms: 0, cls: 0.002, fcp_ms: 1700, si_ms: 1700, ttfb_ms: 24, field_data: null };
    assert.match(vitalGroups(row)[0].label, /lab test/);
    const field = vitalGroups({ ...row, field_data: { scope: 'origin', metrics: { inp: { percentile: 600 } } } });
    assert.match(field[0].label, /real visitors, last 28 days \(whole site\)/);
    assert.equal(rate('inp', field[0].items[1].value), 'poor');
  });
});

/* ---- With the database ---- */

let db = null;
const SCHEMA = 'site_speed_test';
const NO_DB = 'local Postgres not reachable (docker compose up -d db, and DATABASE_PASSWORD set)';
/** A test that needs the database; skipped when it can't be reached (known only once before() has run). */
const dbTest = (name, fn) => test(name, async (t) => (db ? fn() : t.skip(NO_DB)));

before(async () => {
  if (!process.env.DATABASE_PASSWORD) return;
  const conn = knex({
    client: 'pg',
    connection: { host: '127.0.0.1', port: 55435, database: 'cms', user: 'cms', password: process.env.DATABASE_PASSWORD, connectionTimeoutMillis: 3000 },
    searchPath: [SCHEMA],
    pool: { min: 0, max: 4 },
  });
  try {
    await conn.raw(`drop schema if exists ${SCHEMA} cascade; create schema ${SCHEMA}`);
    await speed.createTables(conn);
    await speed.createTables(conn); // twice: as on every start
    db = conn;
  } catch {
    await conn.destroy();
  }
});
after(async () => {
  if (!db) return;
  await db.raw(`drop schema if exists ${SCHEMA} cascade`);
  await db.destroy();
});

describe('running checks (database)', () => {
  const ok = (calls = []) => async (u) => {
    const strategy = new URL(u).searchParams.get('strategy');
    calls.push(strategy);
    return answer({ lighthouseResult: strategy === 'desktop' ? desktopLhr : mobileLhr });
  };

  dbTest('checks each page on mobile then desktop, stores each, and stores a failure without the key', async () => {
    const calls = [];
    assert.deepEqual(await speed.runSiteSpeed(db, 'manual', [TEST_URL.slice(0, -1)], { env: ON, fetchImpl: ok(calls), pauseMs: 0 }), { saved: 2, failed: 0 });
    assert.deepEqual(calls, ['mobile', 'desktop']);
    const { rows } = await db.raw('select strategy, performance, source, url from site_speed_runs where url = ? order by id', [TEST_URL]);
    assert.deepEqual(rows, [
      { strategy: 'mobile', performance: 96, source: 'manual', url: TEST_URL },
      { strategy: 'desktop', performance: 100, source: 'manual', url: TEST_URL },
    ]);

    const failing = async () => answer({ error: { message: `quota for ${ON.PSI_API_KEY} used up` } }, 429);
    const quiet = { warn() {}, error() {} };
    assert.deepEqual(await speed.runSiteSpeed(db, 'scheduled', [TEST_URL], { env: ON, fetchImpl: failing, pauseMs: 0, log: quiet }), { saved: 0, failed: 2 });
    const errors = (await db.raw('select error from site_speed_runs where url = ? and error is not null', [TEST_URL])).rows;
    assert.equal(errors.length, 2);
    for (const e of errors) {
      assert.match(e.error, /429/);
      assert.ok(!e.error.includes(ON.PSI_API_KEY));
    }
    const all = JSON.stringify((await db.raw('select * from site_speed_runs')).rows);
    assert.ok(!all.includes(ON.PSI_API_KEY));
    assert.equal(speed.speedState.running, false);
    assert.equal(await speed.scheduledRunDue(db, 24), false);
  });

  dbTest('does nothing when switched off, without a key or without pages', async () => {
    assert.equal(await speed.runSiteSpeed(db, 'scheduled', [TEST_URL], { env: {} }), null);
    assert.equal(await speed.runSiteSpeed(db, 'scheduled', [TEST_URL], { env: { SITE_SPEED_MODE: 'on' } }), null);
    assert.equal(await speed.runSiteSpeed(db, 'scheduled', [], { env: ON }), null);
  });

  dbTest('one run at a time: in this process, and across processes (advisory lock)', async () => {
    let release;
    const slow = async () => { await new Promise((r) => { release = r; }); return answer({ lighthouseResult: mobileLhr }); };
    const first = speed.runSiteSpeed(db, 'manual', [TEST_URL], { env: ON, fetchImpl: slow, pauseMs: 0 });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(await speed.runSiteSpeed(db, 'manual', [TEST_URL], { env: ON, fetchImpl: ok(), pauseMs: 0 }), null);
    release();
    await new Promise((r) => setTimeout(r, 20));
    release();
    assert.deepEqual(await first, { saved: 2, failed: 0 });

    // Another process holds the lock (another connection here): this one doesn't run, and leaves no state behind.
    const other = await db.client.acquireConnection();
    try {
      await other.query('select pg_advisory_lock(7305824)');
      assert.equal(await speed.runSiteSpeed(db, 'manual', [TEST_URL], { env: ON, fetchImpl: ok(), pauseMs: 0 }), null);
      assert.equal(speed.speedState.running, false);
    } finally {
      await other.query('select pg_advisory_unlock(7305824)');
      await db.client.releaseConnection(other);
    }
    assert.deepEqual(await speed.runSiteSpeed(db, 'manual', [TEST_URL], { env: ON, fetchImpl: ok(), pauseMs: 0 }), { saved: 2, failed: 0 });
  });

  dbTest('keeps the full report, and reads it back as it was', async () => {
    const id = await speed.saveResult(db, speed.parsePsi(mobileLhr), 'manual', 'note');
    const saved = await speed.loadReport(db, id);
    assert.equal(saved.url, DEMO);
    assert.equal(saved.strategy, 'mobile');
    assert.deepEqual(saved.lhr, mobileLhr);
    assert.equal(await speed.hasReport(db, id), true);
    assert.equal(await speed.loadReport(db, '999999999999'), null);
    assert.equal(await speed.loadReport(db, '1 or 1=1'), null);
    const listed = (await speed.listRuns(db)).find((r) => r.id === id);
    assert.equal(listed.has_report, true);
    assert.equal(listed.note, 'note');
    assert.equal(typeof listed.cls, 'number');
  });

  dbTest(`deletes runs and their reports older than ${speed.KEEP_DAYS} days`, async () => {
    const OLD_URL = 'https://speed-old-test.example/';
    const base = speed.parsePsi(mobileLhr);
    const day = 24 * 60 * 60 * 1000;
    const oldId = await speed.saveResult(db, { ...base, url: OLD_URL, fetchedAt: new Date(Date.now() - 91 * day).toISOString(), report: { old: true } }, 'scheduled');
    const newId = await speed.saveResult(db, { ...base, url: OLD_URL, fetchedAt: new Date(Date.now() - 89 * day).toISOString(), report: { new: true } }, 'scheduled');
    assert.ok((await speed.deleteOldRuns(db)) >= 1);
    const ids = (await speed.listRuns(db)).filter((r) => r.url === OLD_URL).map((r) => r.id);
    assert.deepEqual(ids, [newId]);
    assert.equal(await speed.hasReport(db, oldId), false);
  });

  dbTest(`keeps the newest ${speed.REPORTS_KEPT} reports per page and device; the runs stay`, async () => {
    const base = speed.parsePsi(mobileLhr);
    const PRUNE_URL = 'https://speed-prune-test.example/';
    for (let i = 0; i <= speed.REPORTS_KEPT; i++) {
      const at = new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
      await speed.saveResult(db, { ...base, url: PRUNE_URL, fetchedAt: at, report: { tiny: i } }, 'scheduled');
    }
    const { rows: [counts] } = await db.raw(
      `select count(*)::int as runs, count(s.run_id)::int as reports
         from site_speed_runs r left join site_speed_reports s on s.run_id = r.id where r.url = ?`,
      [PRUNE_URL],
    );
    assert.deepEqual(counts, { runs: speed.REPORTS_KEPT + 1, reports: speed.REPORTS_KEPT });
    const { rows: [first] } = await db.raw('select id from site_speed_runs where url = ? order by fetched_at limit 1', [PRUNE_URL]);
    assert.equal(await speed.loadReport(db, first.id), null);
  });

  dbTest('the report page: one-time link, Lighthouse viewer, its own CSP', async () => {
    global.strapi = { db: { connection: db } };
    try {
      const { controllers } = require('../src/plugins/site-speed/server');
      const id = await speed.saveResult(db, speed.parsePsi(mobileLhr), 'manual', 'viewer test');
      const ctx = (params) => {
        const headers = {};
        return { params, headers, status: 200, set: (k, v) => { headers[k.toLowerCase()] = v; }, notFound(m) { this.status = 404; this.body = m; } };
      };

      const issue = ctx({ id });
      await controllers.speed.reportToken(issue);
      const path = issue.body.path;
      assert.match(path, /^\/site-speed\/report\/[\w-]{40,}$/);
      const missing = ctx({ id: '999999999999' });
      await controllers.speed.reportToken(missing);
      assert.equal(missing.status, 404);

      const page = ctx({ token: path.split('/').pop() });
      page.headers['content-security-policy'] = "default-src 'self'"; // as strapi::security left it
      await controllers.speed.report(page);
      assert.equal(page.status, 200);
      assert.match(page.type, /text\/html/);
      const csp = page.headers['content-security-policy'];
      const nonce = /'nonce-([^']+)'/.exec(csp)[1];
      assert.equal(page.body.match(new RegExp(`<script nonce="${nonce.replace(/[+/]/g, '\\$&')}">`, 'g')).length, 2);
      assert.equal(page.headers['cache-control'], 'no-store');

      const again = ctx({ token: path.split('/').pop() });
      await controllers.speed.report(again);
      assert.equal(again.status, 404);
    } finally {
      delete global.strapi;
    }
  });
});
