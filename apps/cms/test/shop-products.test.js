'use strict';

/*
 * The product picker's list (src/plugins/shop-products): an admin route only, behind admin::isAuthenticatedAdmin, and
 * no public /api route. The controller answers the list, or 502 when the shop can't be reached.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const plugin = require('../src/plugins/shop-products/strapi-server');
global.strapi = { log: { warn() {} } };

test('shop products: only a signed-in admin can read the list; the public has no route', () => {
  const groups = Object.values(plugin.routes);
  assert.ok(groups.length > 0);
  for (const g of groups) {
    assert.equal(g.type, 'admin', 'admin routes only');
    for (const r of g.routes) {
      assert.notEqual(r.config?.auth, false, `${r.path} must not switch auth off`);
      assert.ok(r.config?.policies?.includes('admin::isAuthenticatedAdmin'), `${r.path} needs a signed-in admin`);
    }
  }
  const api = path.join(__dirname, '..', 'src', 'api');
  const routeFiles = fs.readdirSync(api, { recursive: true }).filter((f) => /routes[\/].+\.js$/.test(f));
  for (const f of routeFiles) assert.doesNotMatch(fs.readFileSync(path.join(api, f), 'utf8'), /shop-products/, `${f} exposes the list publicly`);
});

test('shop products: the controller answers the list, or 502 when the shop is not reachable', async () => {
  const { list } = plugin.controllers.products;
  const saved = { url: process.env.WEB_REFRESH_URL, secret: process.env.CMS_REFRESH_SECRET, fetch: global.fetch };
  try {
    delete process.env.WEB_REFRESH_URL;
    const down = {};
    await list(down);
    assert.equal(down.status, 502);

    process.env.WEB_REFRESH_URL = 'http://shop.test/api/cms/refresh';
    process.env.CMS_REFRESH_SECRET = 'test-only';
    let asked = null;
    global.fetch = async (url, init) => {
      asked = { url: String(url), secret: init.headers['x-cms-secret'] };
      return new Response(JSON.stringify({ products: [{ uid: 'u1', handle: 'tote', title: 'Tote', images: [] }] }));
    };
    const ok = {};
    await list(ok);
    assert.deepEqual(ok.body.products.map((p) => p.handle), ['tote']);
    assert.deepEqual(asked, { url: 'http://shop.test/api/cms/products', secret: 'test-only' });
  } finally {
    if (saved.url === undefined) delete process.env.WEB_REFRESH_URL; else process.env.WEB_REFRESH_URL = saved.url;
    if (saved.secret === undefined) delete process.env.CMS_REFRESH_SECRET; else process.env.CMS_REFRESH_SECRET = saved.secret;
    global.fetch = saved.fetch;
  }
});
