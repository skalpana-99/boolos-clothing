import assert from 'node:assert/strict';
import { test } from 'node:test';

// lib/env.ts needs these at import; placeholders are enough here.
for (const k of ['SESSION_SECRET', 'PORTS_SECRET', 'CMS_REFRESH_SECRET']) process.env[k] ||= 'x'.repeat(32);
const { mediaUrl } = await import('../src/lib/cms.ts');

test('media URLs go through the image proxy when IMAGE_PROXY_URL is set, else the public CMS address', () => {
  const m = { url: '/uploads/logo_abc.webp' } as Parameters<typeof mediaUrl>[0];
  process.env.CMS_PUBLIC_URL = 'https://cms.test';
  delete process.env.IMAGE_PROXY_URL;
  assert.equal(mediaUrl(m), 'https://cms.test/uploads/logo_abc.webp');
  process.env.IMAGE_PROXY_URL = 'https://img.test/img/';
  assert.equal(mediaUrl(m), 'https://img.test/img/uploads/logo_abc.webp');
  assert.equal(mediaUrl({ url: 'https://elsewhere.test/a.jpg' } as Parameters<typeof mediaUrl>[0]), 'https://elsewhere.test/a.jpg');
  assert.equal(mediaUrl(null), null);
});
