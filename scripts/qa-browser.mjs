/*
 * The in-browser part of QA: page screenshots (phone and desktop) and checks a real browser sees.
 * Used by scripts/qa.mjs. Drives Chromium with playwright-core 1.64.0 (no install script, no browser download).
 *
 * Chromium: the browser Playwright already installed on this PC (%LOCALAPPDATA%\ms-playwright, or PLAYWRIGHT_BROWSERS_PATH).
 * Nothing is ever fetched from here. If none is found the browser checks are reported as "not run", and the only
 * allowed fix is `npx playwright@1.64.0 install chromium`, listed in docs/downloads.md first.
 *
 * Per page and viewport:
 *   - a full-page screenshot
 *   - console errors and failed requests (any 4xx/5xx or network error the page itself asked for)
 *   - accessibility: axe-core 4.14.0 (WCAG 2.x A and AA rules). Serious and critical findings fail the check;
 *     moderate and minor ones are listed but do not fail it
 *   - timing: largest contentful paint (a stand-in until Lighthouse is approved)
 *   - phone width: no sideways scrolling
 * QA_COLOR_SCHEME=dark runs it all with the browser set to dark mode.
 */
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

const VIEWPORTS = { phone: { width: 390, height: 844 }, desktop: { width: 1366, height: 900 } };
const LCP_BUDGET_MS = 2500;

/** The newest Chromium Playwright has already put on this PC, or null. Prefers the small headless shell. */
export function findChromium(env = process.env) {
  const macCache = join(homedir(), 'Library', 'Caches', 'ms-playwright');
  const defaultCache = existsSync(macCache) ? macCache : join(env.LOCALAPPDATA || join(homedir(), '.cache'), 'ms-playwright');
  const root = env.PLAYWRIGHT_BROWSERS_PATH || defaultCache;
  if (!existsSync(root)) return null;
  const candidates = [
    ['chromium_headless_shell-', ['chrome-headless-shell-win64/chrome-headless-shell.exe', 'chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-headless-shell-mac-arm64/chrome-headless-shell', 'chrome-headless-shell-mac-x64/chrome-headless-shell']],
    ['chromium-', ['chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium', 'chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-linux64/chrome', 'chrome-linux/chrome']],
  ];
  for (const [prefix, exes] of candidates) {
    const dirs = readdirSync(root)
      .filter((d) => d.startsWith(prefix) && /-\d+$/.test(d) && existsSync(join(root, d, 'INSTALLATION_COMPLETE')))
      .sort((a, b) => Number(b.split('-').at(-1)) - Number(a.split('-').at(-1)));
    for (const d of dirs) for (const exe of exes) if (existsSync(join(root, d, exe))) return join(root, d, exe);
  }
  return null;
}

const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');

/** axe-core inside the page. Returns [problem text, fails the check?] pairs. */
async function axeChecks(page) {
  // Let entrance animations finish first: axe would otherwise measure half-faded text (infinite ones are skipped).
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
  await page.addScriptTag({ path: AXE });
  const violations = await page.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, count: v.nodes.length, where: v.nodes[0]?.target?.join(' ') }));
  });
  return violations.map((v) => [`${v.impact ?? 'minor'}: ${v.help} [${v.id}] x${v.count} (first: ${v.where})`, v.impact === 'serious' || v.impact === 'critical']);
}

/**
 * Screenshots and browser checks for `paths` on `base`. Returns { ok, detail, items, shots } or null when no
 * Chromium is on this PC.
 */
export async function browserChecks(base, paths, shotDir) {
  const executablePath = findChromium();
  if (!executablePath) return null;
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true });
  const problems = [];
  const notes = []; // listed in the report, but do not fail the check
  const shots = [];
  try {
    mkdirSync(shotDir, { recursive: true });
    for (const [vpName, viewport] of Object.entries(VIEWPORTS)) {
      // QA_COLOR_SCHEME=dark checks a site's dark theme (pages that follow the computer's setting).
      const context = await browser.newContext({ viewport, serviceWorkers: 'block', colorScheme: process.env.QA_COLOR_SCHEME === 'dark' ? 'dark' : 'light' });
      for (const path of paths) {
        const page = await context.newPage();
        const errors = [];
        page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 200)}`); });
        page.on('pageerror', (e) => errors.push(`script error: ${e.message.slice(0, 200)}`));
        page.on('requestfailed', (r) => errors.push(`request failed: ${r.url()}`));
        page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()}: ${r.url()}`); });
        await page.addInitScript(() => {
          window.__lcp = 0;
          new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
        });
        const res = await page.goto(base + path, { waitUntil: 'load', timeout: 30_000 }).catch((e) => ({ status: () => 0, err: e }));
        if (!res || res.status() >= 400 || res.status() === 0) {
          problems.push(`${vpName} ${path}: did not load (${res?.status?.() ?? 0})`);
          await page.close();
          continue;
        }
        await page.waitForTimeout(300);
        const file = `${vpName}${path === '/' ? '-home' : path.replace(/[^a-z0-9]+/gi, '-')}.png`;
        await page.screenshot({ path: join(shotDir, file), fullPage: true });
        shots.push(file);
        const lcp = Math.round(await page.evaluate(() => window.__lcp));
        if (lcp > LCP_BUDGET_MS) problems.push(`${vpName} ${path}: largest paint ${lcp} ms (budget ${LCP_BUDGET_MS} ms)`);
        for (const p of new Set(errors)) problems.push(`${vpName} ${path}: ${p}`);
        // Accessibility is the same at every width: checked once, on the phone pass.
        if (vpName === 'phone') {
          for (const [text, fails] of await axeChecks(page)) (fails ? problems : notes).push(`${path}: ${text}`);
          const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
          if (wide) problems.push(`phone ${path}: page scrolls sideways`);
        }
        await page.close();
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  return {
    ok: problems.length === 0,
    detail: `${shots.length} screenshot(s) of ${paths.length} page(s), ${problems.length} problem(s), ${notes.length} minor accessibility note(s); Chromium ${executablePath.split(/[\\/]/).find((p) => /^chromium/.test(p))}`,
    items: [...problems, ...notes.map((n) => `(note) ${n}`)],
    shots,
  };
}
