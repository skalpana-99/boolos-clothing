'use strict';

/*
 * Site speed: Google PageSpeed Insights (the service behind pagespeed.web.dev) for the shop's public pages, mobile
 * then desktop, every result kept in site_speed_runs. Ported from THP's orders service (handoff-site-speed/).
 *
 * Only page addresses from the shop's sitemap are sent to Google: no customer data. Off unless SITE_SPEED_MODE=on
 * with PSI_API_KEY set. The key never appears in a log line, an error or the database (redactKey).
 *
 * Every function that touches the database takes `db`, a knex instance (strapi.db.connection in the CMS), so the
 * tests can hand in their own.
 */
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const zlib = require('node:zlib');

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

const STRATEGIES = ['mobile', 'desktop'];
const PSI_ENDPOINT = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'];

/** The settings from the environment, read on every use so a restart is not the only way to see a change in tests. */
function config(env = process.env) {
  const hours = Number.parseInt(env.SITE_SPEED_INTERVAL_HOURS ?? '', 10);
  return {
    mode: env.SITE_SPEED_MODE === 'on' ? 'on' : 'off',
    intervalHours: Number.isInteger(hours) && hours >= 1 && hours <= 24 * 30 ? hours : 24,
    key: env.PSI_API_KEY || undefined,
  };
}

/* The two tables, as in the reference's migrations 010 and 012. Plain tables, not content types, so nothing shows
   in the Content Manager. Created on every start if missing. */
const SCHEMA_SQL = `
create table if not exists site_speed_runs (
  id bigserial primary key,
  url text not null,
  strategy text not null check (strategy in ('mobile', 'desktop')),
  fetched_at timestamptz not null,
  performance smallint,
  accessibility smallint,
  best_practices smallint,
  seo smallint,
  fcp_ms integer,
  lcp_ms integer,
  tbt_ms integer,
  cls numeric(8, 4),
  si_ms integer,
  ttfb_ms integer,
  field_data jsonb,
  lighthouse_version text,
  source text not null check (source in ('scheduled', 'manual', 'import')),
  note text,
  failed_audits jsonb not null default '[]',
  report_url text,
  error text,
  import_key text unique,
  created_at timestamptz not null default now()
);
create index if not exists site_speed_runs_page on site_speed_runs (url, strategy, fetched_at desc);
create table if not exists site_speed_reports (
  run_id bigint primary key references site_speed_runs (id) on delete cascade,
  lhr_gzip bytea not null,
  created_at timestamptz not null default now()
);`;

const createTables = (db) => db.raw(SCHEMA_SQL);

/** Same page, same key: "https://x.app" and "https://x.app/" are one page. */
function normaliseUrl(u) {
  try {
    const url = new URL(u);
    url.hash = '';
    return url.href;
  } catch {
    return u;
  }
}

/** pagespeed.web.dev's own page for this address and device. It always runs a fresh check. */
const reportUrl = (url, strategy) => `https://pagespeed.web.dev/analysis?url=${encodeURIComponent(url)}&form_factor=${strategy}`;

/** Removes the API key from anything that might be logged, stored or shown. */
function redactKey(text, key = config().key) {
  let out = String(text).replace(/([?&]key=)[^&\s"']+/gi, '$1REDACTED');
  if (key) out = out.split(key).join('REDACTED');
  return out;
}

const FIELD_KEYS = {
  LARGEST_CONTENTFUL_PAINT_MS: 'lcp',
  INTERACTION_TO_NEXT_PAINT: 'inp',
  CUMULATIVE_LAYOUT_SHIFT_SCORE: 'cls',
  FIRST_CONTENTFUL_PAINT_MS: 'fcp',
  EXPERIMENTAL_TIME_TO_FIRST_BYTE: 'ttfb',
};

/** Real-visitor data: { scope: 'page' | 'origin', overall, metrics: { lcp: { percentile, category }, ... } }. */
function fieldData(exp, scope) {
  const raw = exp?.metrics;
  if (!raw || typeof raw !== 'object') return null;
  const metrics = {};
  for (const [name, key] of Object.entries(FIELD_KEYS)) {
    const m = raw[name];
    if (!m || typeof m.percentile !== 'number') continue;
    // The API gives CLS multiplied by 100 (a percentile of 5 is a score of 0.05).
    metrics[key] = { percentile: key === 'cls' ? m.percentile / 100 : m.percentile, category: String(m.category ?? '') };
  }
  if (!Object.keys(metrics).length) return null;
  return { scope, overall: exp.overall_category ? String(exp.overall_category) : null, metrics };
}

const score = (v) => (typeof v === 'number' ? Math.round(v * 100) : null);
const num = (v, digits = 0) => (typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(digits)) : null);

/** One PageSpeed result as a row. Takes either the API's whole answer or only its lighthouseResult. */
function parsePsi(body, fallbackStrategy) {
  const b = body ?? {};
  const lhr = b.lighthouseResult ?? b;
  if (!lhr?.categories || !lhr?.audits) throw new Error('Not a PageSpeed result: no categories or audits.');
  const formFactor = lhr.configSettings?.formFactor;
  const strategy = formFactor === 'desktop' || formFactor === 'mobile' ? formFactor : (fallbackStrategy ?? 'mobile');
  const url = normaliseUrl(String(lhr.requestedUrl ?? b.id ?? lhr.finalUrl ?? ''));
  const audit = (id) => lhr.audits[id]?.numericValue;

  const categoryOf = new Map();
  const metricAudits = new Set();
  for (const [cat, c] of Object.entries(lhr.categories)) {
    for (const ref of c.auditRefs ?? []) {
      if (!categoryOf.has(ref.id)) categoryOf.set(ref.id, cat);
      if (ref.group === 'metrics') metricAudits.add(ref.id);
    }
  }
  const failedAudits = Object.values(lhr.audits)
    .filter((a) => typeof a.score === 'number' && a.score < 0.9 && !metricAudits.has(a.id)
      && !['informative', 'manual', 'notApplicable', 'error'].includes(a.scoreDisplayMode))
    .sort((x, y) => x.score - y.score)
    .slice(0, 15)
    .map((a) => ({
      id: String(a.id),
      title: String(a.title ?? a.id),
      score: Math.round(a.score * 100) / 100,
      displayValue: a.displayValue ? String(a.displayValue) : null,
      category: categoryOf.get(a.id) ?? null,
    }));

  const page = b.loadingExperience;
  const field = page && !page.origin_fallback ? fieldData(page, 'page') : null;

  return {
    url,
    strategy,
    fetchedAt: new Date(lhr.fetchTime ?? b.analysisUTCTimestamp ?? Date.now()).toISOString(),
    performance: score(lhr.categories.performance?.score),
    accessibility: score(lhr.categories.accessibility?.score),
    bestPractices: score(lhr.categories['best-practices']?.score),
    seo: score(lhr.categories.seo?.score),
    fcpMs: num(audit('first-contentful-paint')),
    lcpMs: num(audit('largest-contentful-paint')),
    tbtMs: num(audit('total-blocking-time')),
    cls: num(audit('cumulative-layout-shift'), 4),
    siMs: num(audit('speed-index')),
    ttfbMs: num(audit('server-response-time')),
    fieldData: field ?? fieldData(b.originLoadingExperience, 'origin'),
    lighthouseVersion: lhr.lighthouseVersion ? String(lhr.lighthouseVersion) : null,
    failedAudits,
    reportUrl: reportUrl(url, strategy),
    report: lhr,
  };
}

/** One call to the PageSpeed API. Throws with the key removed from the message. */
async function fetchPsi(url, strategy, key, opts = {}) {
  const q = new URLSearchParams({ url, strategy, key });
  for (const c of CATEGORIES) q.append('category', c);
  try {
    const res = await (opts.fetchImpl ?? fetch)(`${PSI_ENDPOINT}?${q}`, { signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`PageSpeed answered ${res.status}: ${body?.error?.message ?? res.statusText}`);
    return parsePsi(body, strategy);
  } catch (err) {
    const msg = err instanceof Error ? (err.name === 'TimeoutError' ? 'PageSpeed did not answer within the time limit.' : err.message) : String(err);
    throw new Error(redactKey(msg, key));
  }
}

/** Full reports kept per page and device (about 250 KB each). */
const REPORTS_KEPT = 60;

/** Saves a run and, when it carries one, its full report. Returns the new run's id. */
async function saveResult(db, r, source, note = null) {
  const { rows } = await db.raw(
    `insert into site_speed_runs (url, strategy, fetched_at, performance, accessibility, best_practices, seo,
        fcp_ms, lcp_ms, tbt_ms, cls, si_ms, ttfb_ms, field_data, lighthouse_version, source, note, failed_audits, report_url)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     returning id`,
    [
      r.url, r.strategy, r.fetchedAt, r.performance, r.accessibility, r.bestPractices, r.seo,
      r.fcpMs, r.lcpMs, r.tbtMs, r.cls, r.siMs, r.ttfbMs, r.fieldData ? JSON.stringify(r.fieldData) : null,
      r.lighthouseVersion, source, note, JSON.stringify(r.failedAudits ?? []), r.reportUrl,
    ],
  );
  const id = String(rows[0].id);
  if (r.report) await saveReport(db, id, r.report);
  return id;
}

async function saveReport(db, runId, report) {
  const lhr = report.lighthouseResult ?? report;
  await db.raw('insert into site_speed_reports (run_id, lhr_gzip) values (?, ?) on conflict (run_id) do nothing', [runId, await gzip(JSON.stringify(lhr))]);
  // Older reports of the same page and device go, the newest REPORTS_KEPT stay; the runs themselves stay.
  await db.raw(
    `delete from site_speed_reports where run_id in (
       select id from (
         select r.id, row_number() over (partition by r.url, r.strategy order by r.fetched_at desc, r.id desc) as n
           from site_speed_runs r join site_speed_reports s on s.run_id = r.id
          where r.source <> 'import'
            and (r.url, r.strategy) in (select url, strategy from site_speed_runs where id = ?)
       ) ranked where n > ?)`,
    [runId, REPORTS_KEPT],
  );
}

/** A saved run with its full report (the lighthouseResult), or null when none was kept. */
async function loadReport(db, runId) {
  if (!/^\d{1,18}$/.test(String(runId))) return null;
  const { rows } = await db.raw(
    'select r.url, r.strategy, r.fetched_at, s.lhr_gzip from site_speed_reports s join site_speed_runs r on r.id = s.run_id where s.run_id = ?',
    [String(runId)],
  );
  const row = rows[0];
  if (!row) return null;
  return { url: row.url, strategy: row.strategy, fetchedAt: new Date(row.fetched_at), lhr: JSON.parse(String(await gunzip(row.lhr_gzip))) };
}

/** True when a full report was kept for this run. */
async function hasReport(db, runId) {
  if (!/^\d{1,18}$/.test(String(runId))) return false;
  const { rows } = await db.raw('select 1 from site_speed_reports where run_id = ?', [String(runId)]);
  return rows.length > 0;
}

async function saveFailure(db, url, strategy, source, error) {
  await db.raw(
    'insert into site_speed_runs (url, strategy, fetched_at, source, error, report_url) values (?, ?, now(), ?, ?, ?)',
    [url, strategy, source, error.slice(0, 1000), reportUrl(url, strategy)],
  );
}

/** Runs (and their reports) older than this many days are deleted after each check (Damitha, 5 Nov). */
const KEEP_DAYS = 90;

async function deleteOldRuns(db, days = KEEP_DAYS) {
  const { rowCount } = await db.raw(`delete from site_speed_runs where fetched_at < now() - make_interval(days => ?)`, [days]);
  return rowCount ?? 0;
}

/**
 * The newest runs for the page, with whether each kept its full report. The field data and the "to improve" list
 * (the bulky parts) come only with each page and device's latest run, the one the page shows them for.
 */
async function listRuns(db, limit = 6000) {
  const { rows } = await db.raw(
    `select id, url, strategy, fetched_at, performance, accessibility, best_practices, seo, fcp_ms, lcp_ms, tbt_ms, cls, si_ms,
            ttfb_ms, case when n = 1 then field_data end as field_data, lighthouse_version, source, note,
            case when n = 1 then failed_audits else '[]' end as failed_audits, report_url, error, has_report
       from (select r.*, exists (select 1 from site_speed_reports s where s.run_id = r.id) as has_report,
                    row_number() over (partition by r.url, r.strategy, (r.error is null) order by r.fetched_at desc, r.id desc) as n
               from site_speed_runs r) ranked
      order by fetched_at desc, id desc limit ?`,
    [limit],
  );
  // Inside Strapi, jsonb comes back as text (Strapi turns off pg's JSON parsing), so parse it here.
  const json = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
  return rows.map((r) => ({ ...r, id: String(r.id), cls: r.cls === null ? null : Number(r.cls), field_data: json(r.field_data), failed_audits: json(r.failed_audits) ?? [] }));
}

/** Shared by the scheduler and "Run now". */
const speedState = { running: false, lastManualAt: null };

const MANUAL_COOLDOWN_MS = 2 * 60 * 1000;

const REFUSAL_MESSAGES = {
  off: 'Site speed checks are switched off (SITE_SPEED_MODE=off).',
  nokey: 'No PageSpeed API key is set (PSI_API_KEY).',
  nourls: 'No pages chosen.',
  running: 'A check is already running. It takes a minute or two per page; refresh to see the results.',
  recent: 'A check was started less than 2 minutes ago. Try again shortly.',
};

/** Why "Run now" is refused right now, or null when it may start. Leave out `pages` to ask before pages are chosen. */
function runNowRefusal(c = config(), pages = undefined, state = speedState, now = Date.now()) {
  if (c.mode !== 'on') return 'off';
  if (!c.key) return 'nokey';
  if (pages !== undefined && !pages.length) return 'nourls';
  if (state.running) return 'running';
  if (state.lastManualAt !== null && now - state.lastManualAt < MANUAL_COOLDOWN_MS) return 'recent';
  return null;
}

/** Page addresses from an admin request: http(s) only, normalised, no repeats, at most 200. */
function cleanPages(list) {
  if (!Array.isArray(list)) return [];
  const out = new Set();
  for (const raw of list) {
    if (typeof raw !== 'string') continue;
    try {
      const u = new URL(raw);
      if (u.protocol === 'https:' || u.protocol === 'http:') out.add(normaliseUrl(u.href));
    } catch {
      // not an address: skipped
    }
  }
  return [...out].slice(0, 200);
}

const ADVISORY_LOCK = 7305824;

/**
 * Checks each page, mobile then desktop, one call at a time with a pause between calls. One run at a time per
 * process (speedState) and across processes (a Postgres advisory lock, taken and released on one connection).
 * A failed call is stored as a failed row and the run carries on. Null when it didn't run.
 */
async function runSiteSpeed(db, source, pages, opts = {}) {
  const c = config(opts.env);
  if (speedState.running || c.mode !== 'on' || !c.key || !pages.length) return null;
  speedState.running = true;
  let conn;
  try {
    conn = await db.client.acquireConnection();
    const got = await conn.query('select pg_try_advisory_lock($1) as ok', [ADVISORY_LOCK]);
    if (!got.rows[0]?.ok) return null;
    let saved = 0;
    let failed = 0;
    let first = true;
    try {
      for (const raw of pages) {
        const url = normaliseUrl(raw);
        for (const strategy of STRATEGIES) {
          if (!first) await new Promise((r) => setTimeout(r, opts.pauseMs ?? 5000));
          first = false;
          try {
            const result = await fetchPsi(url, strategy, c.key, opts);
            // Stored under the address as listed, even if the site redirected.
            await saveResult(db, { ...result, url, reportUrl: reportUrl(url, strategy) }, source);
            saved++;
          } catch (err) {
            const message = redactKey(err instanceof Error ? err.message : String(err), c.key);
            (opts.log ?? console).warn(`[site speed] ${strategy} ${url} failed: ${message}`);
            await saveFailure(db, url, strategy, source, message);
            failed++;
          }
        }
      }
      await deleteOldRuns(db);
    } finally {
      await conn.query('select pg_advisory_unlock($1)', [ADVISORY_LOCK]);
    }
    return { saved, failed };
  } finally {
    if (conn) await db.client.releaseConnection(conn);
    speedState.running = false;
  }
}

/** "Run now": starts in the background; the caller has checked runNowRefusal first. */
function startManualRun(db, pages, opts = {}) {
  speedState.lastManualAt = Date.now();
  runSiteSpeed(db, 'manual', pages, opts).catch((err) => (opts.log ?? console).error(`[site speed] run: ${redactKey(String(err))}`));
}

/** True when the last scheduled or manual run is older than the interval (or there is none). */
async function scheduledRunDue(db, intervalHours = config().intervalHours) {
  const { rows } = await db.raw(
    `select coalesce(max(created_at) < now() - make_interval(hours => ?), true) as due from site_speed_runs where source <> 'import'`,
    [intervalHours],
  );
  return rows[0]?.due ?? true;
}

/*
 * The shop's pages, from its sitemap. The website's address is the origin of WEB_REFRESH_URL (as for the product
 * picker), asked with the x-cms-secret header. The addresses inside are the public ones sent to PageSpeed.
 * A sitemap index is followed one level down, each child read from the same website.
 */
async function sitemapPages(env = process.env, fetchImpl = fetch) {
  if (!env.WEB_REFRESH_URL) return { pages: [], problem: 'WEB_REFRESH_URL is not set, so the shop\'s pages cannot be listed.' };
  const origin = new URL(env.WEB_REFRESH_URL).origin;
  const headers = env.CMS_REFRESH_SECRET ? { 'x-cms-secret': env.CMS_REFRESH_SECRET } : {};
  const read = async (path) => {
    const res = await fetchImpl(`${origin}${path}`, { headers, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`the website answered ${res.status}`);
    return res.text();
  };
  const locs = (xml) => [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map((m) => m[1]
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'));
  try {
    const xml = await read('/sitemap.xml');
    let found = locs(xml);
    if (/<sitemapindex[\s>]/.test(xml)) {
      const children = await Promise.all(found.map((u) => { const c = new URL(u); return read(c.pathname + c.search); }));
      found = children.flatMap(locs);
    }
    return { pages: cleanPages(found), problem: null };
  } catch (err) {
    return { pages: [], problem: `The shop's sitemap could not be read (${err.message}). Try again in a minute.` };
  }
}

/*
 * Short-lived, single-use links to a run's full report. The admin API needs the admin token, which a new browser
 * tab doesn't send, so a signed-in admin route issues one of these and the report page accepts it once, within 60 s.
 * shortcut: kept in this process's memory, so with several CMS instances the link must reach the one that issued
 * it; move them to a table if the CMS ever runs on more than one instance.
 */
const REPORT_TOKEN_MS = 60_000;
const reportTokens = new Map();

function issueReportToken(runId, now = Date.now()) {
  for (const [t, v] of reportTokens) if (v.expires <= now) reportTokens.delete(t);
  const token = crypto.randomBytes(32).toString('base64url');
  reportTokens.set(token, { runId: String(runId), expires: now + REPORT_TOKEN_MS });
  return token;
}

/** The run id for a token, used up on the first try; null when unknown or expired. */
function useReportToken(token, now = Date.now()) {
  const v = reportTokens.get(String(token));
  if (!v) return null;
  reportTokens.delete(String(token));
  return v.expires > now ? v.runId : null;
}

module.exports = {
  STRATEGIES,
  PSI_ENDPOINT,
  REPORTS_KEPT,
  KEEP_DAYS,
  REFUSAL_MESSAGES,
  MANUAL_COOLDOWN_MS,
  config,
  createTables,
  normaliseUrl,
  reportUrl,
  redactKey,
  parsePsi,
  fetchPsi,
  saveResult,
  loadReport,
  hasReport,
  listRuns,
  deleteOldRuns,
  speedState,
  runNowRefusal,
  cleanPages,
  runSiteSpeed,
  startManualRun,
  scheduledRunDue,
  sitemapPages,
  issueReportToken,
  useReportToken,
};
