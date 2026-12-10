'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const check = require('../src/middlewares/upload-content-check');

const file = (name, content) => {
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'upload-check-')), name);
  fs.writeFileSync(p, content);
  return { filepath: p, originalFilename: name };
};
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

test('uploads: markup is refused whatever its name; real images and documents pass', async () => {
  for (const bad of ['<html><script>alert(1)</script>', '\uFEFF  <!DOCTYPE html>', '<?xml version="1.0"?><x/>', '<svg onload="alert(1)"/>', '\n<SCRIPT>x</SCRIPT>']) {
    assert.equal(check.looksLikeMarkup(file('photo.png', bad).filepath), true, bad);
  }
  assert.equal(check.looksLikeMarkup(file('photo.png', PNG).filepath), false);
  assert.equal(check.looksLikeMarkup(file('notes.txt', 'Price list: 3 < 5').filepath), false);

  let passed = false;
  const ctx = { request: { files: { files: [file('ok.png', PNG), file('renamed.png', '<html>')] } } };
  await check()(ctx, async () => { passed = true; });
  assert.equal(passed, false);
  assert.equal(ctx.status, 400);
  assert.match(ctx.body.error.message, /renamed\.png/);

  const fine = { request: { files: { files: file('ok.png', PNG) } } };
  await check()(fine, async () => { passed = true; });
  assert.equal(passed, true);
  await check()({ request: {} }, async () => {});
});

test('SVG drawings are cleaned, not refused: scripts, handlers, embedded HTML and javascript: links go', async () => {
  const evil = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="alert(1)">'
    + '<script>alert(2)</script><foreignObject><iframe src="https://evil.test"></iframe></foreignObject>'
    + '<a xlink:href="javascript:alert(3)"><circle cx="5" cy="5" r="4" fill="#667981" onclick="alert(4)"/></a></svg>';
  const clean = check.cleanSvg(evil);
  assert.ok(clean.includes('<circle'), 'the drawing stays');
  for (const gone of [/onload/i, /<script/i, /alert/, /foreignObject/i, /iframe/i, /javascript:/i, /onclick/i]) assert.doesNotMatch(clean, gone);
  assert.equal(check.cleanSvg('<script>alert(1)</script>'), null); // nothing drawable left

  const logo = file('logo.svg', evil);
  const ctx = { request: { files: { files: logo } } };
  let passed = false;
  await check()(ctx, async () => { passed = true; });
  assert.equal(passed, true);
  const stored = fs.readFileSync(logo.filepath, 'utf8');
  assert.doesNotMatch(stored, /alert|javascript:/);
  assert.equal(logo.mimetype, 'image/svg+xml');
  assert.equal(logo.size, Buffer.byteLength(stored));

  const empty = { request: { files: { files: file('bad.svg', '<svg><script>alert(1)</script></svg>') } } };
  passed = false;
  await check()(empty, async () => { passed = true; });
  assert.equal(passed, true, 'an svg element with only a script left is an empty drawing, which is harmless');
  const notDrawing = { request: { files: { files: file('trick.svg', '<html><body>x</body></html>') } } };
  passed = false;
  await check()(notDrawing, async () => { passed = true; });
  assert.equal(passed, false);
  assert.equal(notDrawing.status, 400);
});
