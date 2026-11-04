#!/usr/bin/env node
/*
 * Automated QA for one running site (plan 3.6). Uses only Node built-ins.
 *
 *   node scripts/qa.mjs [http://127.0.0.1:4321] [--out qa-reports]
 *
 * Checks:
 *   1. health      /livez and /readyz answer; environment is not live (QA never touches live)
 *   2. headers     basic security headers and no-store on shopper pages
 *   3. pages       the shop's key pages answer 200 (home, shop, a collection, a product, basket, policies)
 *   4. links       crawls every same-site link from the home page (max 300 pages): no 404s, no 5xx
 *   5. seo         each crawled page has a <title>, one <h1>, a meta description or a noindex, and a canonical link
 *   6. checkout    the end-to-end checkout (scripts/smoke-checkout.mjs) against the mock or the connector harness
 *   7. browser     screenshots (phone + desktop) and in-browser checks: console errors, failed requests, accessibility
 *                  (axe-core), largest paint, no sideways scroll on phones (scripts/qa-browser.mjs, Chromium already on this PC)
 *   8. library     when the site has the dev-only /library page (never on live): the shared components' behaviour checks
 *                  (scripts/qa-library.mjs: the original browser checks), and /library joins the browser check above
 * Not yet: Lighthouse scores (not now; revisit before the first live site).
 *
 * Writes <out>/<date>-<host>.json and .md, and screenshots in <out>/<date>-<host>/. Exit code 1 when any check fails.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { browserChecks } from './qa-browser.mjs';

const args = process.argv.slice(2);
const base = (args.find((a) => a.startsWith('http')) ?? 'http://127.0.0.1:4321').replace(/\/+$/, '');
const outDir = args.includes('--out') ? args[args.indexOf('--out') + 1] : 'qa-reports';
const MAX_PAGES = 300;
const results = [];
const record = (check, ok, detail, items = []) => results.push({ check, ok, detail, items });

async function get(path) {
  const url = path.startsWith('http') ? path : base + path;
  try {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
    const type = res.headers.get('content-type') ?? '';
    const text = type.includes('text/html') ? await res.text() : '';
    return { url, status: res.status, headers: res.headers, text, location: res.headers.get('location') };
  } catch (e) {
    return { url, status: 0, headers: new Headers(), text: '', error: e.message };
  }
}

// 1. health
const live = await get('/livez');
const ready = await get('/readyz');
let info = {};
try { info = JSON.parse((await (await fetch(base + '/readyz')).text()) || '{}'); } catch { /* reported below */ }
if (info.environment === 'live') {
  console.error('Refusing: this is a live site. QA runs on local, demo and staging only.');
  process.exit(2);
}
record('health', live.status === 200 && ready.status === 200, `livez ${live.status}, readyz ${ready.status}, adapter ${info.adapter}, environment ${info.environment}`);

// 2. headers
const home = await get('/');
const cart = await get('/cart');
const headerProblems = [];
if (!/no-store|private/.test(cart.headers.get('cache-control') ?? '')) headerProblems.push('/cart is cacheable (should be no-store or private)');
if (home.headers.get('x-powered-by')) headerProblems.push('x-powered-by header reveals the server');
if (!home.text.includes('<meta name="viewport"')) headerProblems.push('home has no viewport meta tag');
if (home.headers.get('x-content-type-options') !== 'nosniff') headerProblems.push('no x-content-type-options: nosniff');
if (!home.headers.get('referrer-policy')) headerProblems.push('no referrer-policy');
if (!/DENY|SAMEORIGIN/i.test(home.headers.get('x-frame-options') ?? '') && !/frame-ancestors/.test(home.headers.get('content-security-policy') ?? '')) headerProblems.push('page can be framed by other sites (no x-frame-options / frame-ancestors)');
record('headers', headerProblems.length === 0, headerProblems.length ? `${headerProblems.length} problem(s)` : 'ok', headerProblems);

// 3. key pages
const firstProduct = home.text.match(/href="(\/products\/[^"#?]+)"/)?.[1];
const firstCollection = home.text.match(/href="(\/collections\/[^"#?]+)"/)?.[1];
const keyPages = ['/', '/collections/all', '/collections/sale', firstCollection, firstProduct, '/search?q=loyalty', '/cart', '/checkout', '/pages/innerwear-deals', '/pages/faq', '/policies/shipping-policy', '/account/login'].filter((p, i, a) => p && a.indexOf(p) === i);
const keyFails = [];
for (const p of keyPages) {
  const r = await get(p);
  if (r.status !== 200) keyFails.push(`${p} -> ${r.status}${r.error ? ` (${r.error})` : ''}`);
}
record('pages', keyFails.length === 0, `${keyPages.length - keyFails.length}/${keyPages.length} key pages answer 200`, keyFails);

// 4 + 5. crawl
const SKIP = /^\/(api|checkout|account|orders|mock-gateway|_astro|_harness)(\/|$)|\.(svg|png|jpe?g|webp|css|js|ico|xml|txt)$/;
const seen = new Set();
const queue = ['/'];
const broken = [];
const seoProblems = [];
while (queue.length && seen.size < MAX_PAGES) {
  const path = queue.shift();
  if (seen.has(path)) continue;
  seen.add(path);
  const r = await get(path);
  if (r.status >= 300 && r.status < 400 && r.location?.startsWith('/')) { queue.push(r.location); continue; }
  if (r.status !== 200) { broken.push(`${path} -> ${r.status}`); continue; }
  const html = r.text;
  const titles = (html.match(/<title>/g) ?? []).length;
  const h1s = (html.match(/<h1[\s>]/g) ?? []).length;
  const noindex = /<meta name="robots" content="noindex/.test(html);
  if (titles !== 1) seoProblems.push(`${path}: ${titles} <title> tags`);
  if (h1s !== 1) seoProblems.push(`${path}: ${h1s} <h1> headings (want 1)`);
  if (!noindex && !/<meta name="description"/.test(html)) seoProblems.push(`${path}: no meta description`);
  if (!/<link rel="canonical"/.test(html)) seoProblems.push(`${path}: no canonical link`);
  for (const m of html.matchAll(/<a\s[^>]*href="([^"]+)"/g)) {
    let href = m[1];
    if (href.startsWith(base)) href = href.slice(base.length) || '/';
    if (!href.startsWith('/') || href.startsWith('//')) continue;
    href = href.split('#')[0].split('?')[0] || '/';
    if (SKIP.test(href) || seen.has(href)) continue;
    queue.push(href);
  }
}
record('links', broken.length === 0, `${seen.size} page(s) crawled, ${broken.length} broken`, broken);
record('seo', seoProblems.length === 0, `${seoProblems.length} problem(s) on ${seen.size} page(s)`, seoProblems);

// 6. checkout
const smoke = spawnSync(process.execPath, [join(import.meta.dirname, 'smoke-checkout.mjs'), base], { encoding: 'utf8' });
const smokeLines = (smoke.stdout + smoke.stderr).trim().split('\n');
record('checkout', smoke.status === 0, smokeLines.at(-1) ?? '', smoke.status === 0 ? [] : smokeLines.filter((l) => l.startsWith('FAIL')));

// 7. browser
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const host = new URL(base).host.replace(/[^a-z0-9.-]/gi, '_');
let shots = [];
try {
  const library = (await get('/library')).status === 200;
  const b = await browserChecks(base, library ? [...keyPages, '/library'] : keyPages, join(outDir, `${stamp}-${host}`));
  if (b) { record('browser', b.ok, b.detail, b.items); shots = b.shots; }
  else record('browser', null, 'not run: no Chromium from Playwright on this PC (only `npx playwright@1.64.0 install chromium`, after listing it)');
} catch (e) {
  record('browser', false, `could not run the browser: ${e.message.split(String.fromCharCode(10))[0]}`);
}
// 8. library: behaviour checks for the shared components, on the dev-only /library page.
if ((await get('/library')).status === 200) {
  const run = spawnSync(process.execPath, [join(import.meta.dirname, 'qa-library.mjs'), base], { encoding: 'utf8', timeout: 300_000 });
  const out = `${run.stdout ?? ''}`;
  const summary = out.match(/(\d+)\/(\d+) passed/);
  const fails = out.split(String.fromCharCode(10)).filter((l) => l.startsWith('FAIL')).map((l) => l.replace(/^FAIL\s+/, ''));
  record('library', run.status === 0, summary ? `${summary[1]}/${summary[2]} component checks pass on /library` : `could not run: ${(run.stderr ?? '').split(String.fromCharCode(10))[0]}`, fails);
} else {
  record('library', null, 'not run: no /library page (it is dev only and never on live)');
}
record('lighthouse', null, 'not run: Lighthouse is planned for before the first live site');

// report
const failed = results.filter((r) => r.ok === false);
mkdirSync(outDir, { recursive: true });
const report = { site: base, at: new Date().toISOString(), adapter: info.adapter, environment: info.environment, passed: failed.length === 0, results };
writeFileSync(join(outDir, `${stamp}-${host}.json`), JSON.stringify(report, null, 2) + '\n');
const md = [
  `# QA report: ${base}`,
  '',
  `${report.at} · adapter ${info.adapter} · environment ${info.environment} · **${report.passed ? 'PASSED' : 'FAILED'}**`,
  '',
  '| Check | Result | Detail |',
  '|---|---|---|',
  ...results.map((r) => `| ${r.check} | ${r.ok === null ? 'not run' : r.ok ? 'pass' : '**FAIL**'} | ${r.detail} |`),
  '',
  ...(shots.length ? ['## Screenshots', '', ...shots.map((f) => `- [${f}](${stamp}-${host}/${f})`), ''] : []),
  ...results.filter((r) => r.items.length).flatMap((r) => [`## ${r.check}`, '', ...r.items.slice(0, 50).map((i) => `- ${i}`), '']),
].join('\n');
writeFileSync(join(outDir, `${stamp}-${host}.md`), md + '\n');
for (const r of results) console.log(`${r.ok === null ? 'skip' : r.ok ? 'pass' : 'FAIL'}  ${r.check.padEnd(11)} ${r.detail}`);
console.log(`\nReport: ${join(outDir, `${stamp}-${host}.md`)}`);
process.exit(failed.length ? 1 : 0);
