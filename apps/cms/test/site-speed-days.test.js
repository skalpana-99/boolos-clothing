'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const run = (url, strategy, at, performance, extra = {}) => ({
  url, strategy, fetched_at: at, performance, accessibility: 100, best_practices: 100, seo: 100, error: null, ...extra,
});

test('site speed: runs are grouped by day, newest first, with each page once and the day average', async () => {
  const { groupByDay } = await import('../src/plugins/site-speed/admin/ratings.mjs');
  const days = groupByDay([
    run('https://shop.test/', 'mobile', '2026-11-05T08:00:00Z', 60),
    run('https://shop.test/', 'mobile', '2026-11-05T09:00:00Z', 80), // later run the same day wins
    run('https://shop.test/', 'desktop', '2026-11-05T09:01:00Z', 95),
    run('https://shop.test/sale', 'mobile', '2026-11-05T09:02:00Z', 70),
    run('https://shop.test/sale', 'desktop', '2026-11-05T09:03:00Z', null, { error: 'timed out' }),
    run('https://shop.test/', 'mobile', '2026-11-04T09:00:00Z', 50),
  ]);
  assert.deepEqual(days.map((d) => d.day), ['2026-11-05', '2026-11-04']);
  const [today] = days;
  assert.deepEqual(today.pages.map((p) => p.url), ['https://shop.test/', 'https://shop.test/sale']);
  assert.equal(today.pages[0].mobile.performance, 80);
  assert.equal(today.average.mobile.performance, 75); // (80 + 70) / 2
  assert.equal(today.average.desktop.performance, 95); // the failed check doesn't count
  assert.equal(today.failed, 1);
  assert.equal(days[1].average.desktop.performance, null);
});
