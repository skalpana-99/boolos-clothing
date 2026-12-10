import assert from 'node:assert/strict';
import { test } from 'node:test';

// lib/env.ts insists on these three at load.
for (const k of ['SESSION_SECRET', 'PORTS_SECRET', 'CMS_REFRESH_SECRET']) process.env[k] ||= `test-only-${k}`;
const { clearCmsCache, cms } = await import('../src/lib/cms.ts');

test('sitemap pages: every published Strapi page address, or null when Strapi is down', async () => {
  const real = globalThis.fetch;
  try {
    let asked = '';
    globalThis.fetch = (async (url: string) => {
      asked = String(url);
      return new Response(JSON.stringify({ data: [{ slug: 'home' }, { slug: 'gift-guide' }] }), { status: 200 });
    }) as typeof fetch;
    assert.deepEqual(await cms.pageSlugs(), ['home', 'gift-guide']);
    assert.match(asked, /\/api\/pages\?fields\[0\]=slug&pagination\[pageSize\]=100$/);

    clearCmsCache();
    globalThis.fetch = (async () => { throw new Error('down'); }) as typeof fetch;
    assert.equal(await cms.pageSlugs(), null);
  } finally {
    globalThis.fetch = real;
    clearCmsCache();
  }
});
