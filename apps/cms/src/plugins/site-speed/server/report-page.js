'use strict';

/*
 * A saved run's full report in Lighthouse's own viewer (lighthouse-report/standalone.js, vendored): the same page
 * pagespeed.web.dev shows, as it was on the day of the run. PageSpeed has no address for a past result, so this is
 * the only way back to one. The viewer needs scripts, so this page gets its own policy: its two inline scripts, by
 * nonce, and nothing else.
 */
const fs = require('node:fs');
const path = require('node:path');

let viewer;
const viewerJs = () => (viewer ??= fs.readFileSync(path.join(__dirname, 'lighthouse-report', 'standalone.js'), 'utf8'));

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** U+2028 and U+2029: allowed in JSON, but they end a line in older JavaScript. */
const LINE_SEPARATORS = new RegExp(`[${String.fromCharCode(0x2028, 0x2029)}]`, 'g');
const BACKSLASH = String.fromCharCode(92);

/** JSON that is safe inside a <script>: no "</script>", and no line separators that end a JS string. */
const scriptJson = (v) =>
  JSON.stringify(v).replace(/</g, `${BACKSLASH}u003c`).replace(LINE_SEPARATORS, (c) => `${BACKSLASH}u${c.charCodeAt(0).toString(16)}`);

/** The policy for this page: the nonce'd scripts, inline styles and the report's own data: images. */
const reportCsp = (nonce) =>
  `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data: blob:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`;

function renderLighthouseReport(r, nonce) {
  const title = `${r.strategy === 'desktop' ? 'Desktop' : 'Mobile'} · ${r.fetchedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC · ${r.url}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)}</title>
<style>body{margin:0}</style>
</head>
<body>
<noscript>The Lighthouse report needs JavaScript.</noscript>
<div id="lh-log"></div>
<script nonce="${nonce}">window.__LIGHTHOUSE_JSON__ = ${scriptJson(r.lhr)};</script>
<script nonce="${nonce}">${viewerJs()}
__initLighthouseReport__();</script>
</body>
</html>`;
}

module.exports = { scriptJson, reportCsp, renderLighthouseReport };
