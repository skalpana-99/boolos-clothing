import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { isPreview, previewKey } from '../src/lib/preview.ts';

// The CMS signs, the shop checks: both halves must agree.
const { signPreview, previewKey: cmsKey } = createRequire(import.meta.url)('../../cms/src/preview/index.js');
const now = 1_800_000_000_000;
const link = (path: string, secret = 'k', seconds = 3600) => new URL(`https://shop.test${path}?preview=${signPreview(path, secret, seconds, now)}`);

test('a link the CMS signed opens the draft', () => {
  assert.equal(isPreview(link('/pages/faq'), 'k', now), true);
  assert.equal(isPreview(link('/'), 'k', now), true);
});

test('wrong secret, another page, expired, too long or missing: not a preview', () => {
  assert.equal(isPreview(link('/pages/faq', 'other'), 'k', now), false);
  const moved = link('/pages/faq');
  moved.pathname = '/pages/about';
  assert.equal(isPreview(moved, 'k', now), false);
  assert.equal(isPreview(link('/pages/faq'), 'k', now + 3601_000), false);
  assert.equal(isPreview(link('/pages/faq', 'k', 3 * 86400), 'k', now), false);
  assert.equal(isPreview(new URL('https://shop.test/pages/faq'), 'k', now), false);
  assert.equal(isPreview(new URL('https://shop.test/pages/faq?preview=junk'), 'k', now), false);
  assert.equal(isPreview(link('/pages/faq'), '', now), false);
});

test('both sides make the same key from the shared secret, and none without it', () => {
  assert.equal(previewKey('shared'), cmsKey('shared'));
  assert.notEqual(previewKey('shared'), 'shared');
  assert.equal(previewKey(''), '');
});
