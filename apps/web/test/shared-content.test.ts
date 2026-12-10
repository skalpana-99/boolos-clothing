import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { BRAND_COLOUR_NAMES } from '../src/lib/blocks.ts';
import { BASKET_FALLBACK, colourStyle, colourValue, fillIn, HEADER_FALLBACK, lines, menuTag, QUERIES, shopHref } from '../src/lib/shared-content.ts';

const shop = { whatsapp: '+94 77 287 2626', phone: '+94 11 234 5678' };

test('colour fields: a brand colour by name or a #RRGGBB hex, the hex wins, nothing else reaches CSS', () => {
  assert.equal(colourValue({ brand: 'steel', hex: null }), 'var(--sc-color-steel)');
  assert.equal(colourValue({ brand: 'dark-grey', hex: null }), 'var(--sc-color-ink-soft)');
  assert.equal(colourValue({ brand: 'steel', hex: '#C8102E' }), '#c8102e');
  assert.equal(colourValue(null), undefined);
  assert.equal(colourValue({ brand: null, hex: null }), undefined); // both empty: today's colour
  for (const bad of ['red', '#fff', '#c8102e;}body{display:none', 'url(x)', '#c8102e80', 'var(--x)']) {
    assert.equal(colourValue({ brand: null, hex: bad }), undefined, `hex ${bad} must not pass`);
    assert.equal(colourValue({ brand: bad, hex: null }), undefined, `brand ${bad} must not pass`);
  }
  assert.equal(colourValue({ brand: 'toString', hex: null }), undefined); // only the brand colours' own names
  assert.equal(colourValue({ brand: 'nope', hex: '#000000' }), '#000000');
  assert.equal(colourStyle({ brand: 'sale', hex: null }), 'color:var(--sc-color-sale)');
  assert.equal(colourStyle(undefined), undefined);
});

test('the colour component offers exactly the brand colours, and a checked colour picker', () => {
  const c = JSON.parse(readFileSync(new URL('../../cms/src/components/shared/colour.json', import.meta.url), 'utf8'));
  assert.deepEqual([...c.attributes.brand.enum].sort(), Object.keys(BRAND_COLOUR_NAMES).sort());
  assert.equal(c.attributes.hex.customField, 'plugin::color-picker.color');
  assert.equal(c.attributes.hex.regex, '^#[0-9A-Fa-f]{6}$');
});

test('links: whatsapp opens a chat with the shop number, unsafe links are left out', () => {
  assert.equal(shopHref('whatsapp', shop), 'https://wa.me/94772872626');
  assert.equal(shopHref('whatsapp:Hi Comfort Outlet, I have a question.', shop), 'https://wa.me/94772872626?text=Hi%20Comfort%20Outlet%2C%20I%20have%20a%20question.');
  assert.equal(shopHref('whatsapp', null), null); // no number: no link
  for (const ok of ['/collections/sale', '#top', 'https://example.com/x', 'mailto:a@b.lk', 'tel:+94112345678']) assert.equal(shopHref(ok, shop), ok);
  for (const bad of ['javascript:alert(1)', ' JavaScript:alert(1)', '//evil.example', 'data:text/html,x', 'collections', '', null]) {
    assert.equal(shopHref(bad, shop), null, `${String(bad)} must not pass`);
  }
});

test('wording: {whatsapp} and {phone} become the shop numbers; one line each for address and legal lines', () => {
  assert.equal(fillIn('WhatsApp or call us on {whatsapp}.', shop), 'WhatsApp or call us on +94 77 287 2626.');
  assert.equal(fillIn('Call {phone}', shop), 'Call +94 11 234 5678');
  assert.equal(fillIn('{other} stays', shop), '{other} stays');
  assert.equal(fillIn(null, shop), '');
  assert.deepEqual(lines('Duplication Road\r\nColombo 3\n\n Sri Lanka '), ['Duplication Road', 'Colombo 3', 'Sri Lanka']);
  assert.deepEqual(lines(null), []);
});

test('header menu items keep their dev-tag names', () => {
  assert.equal(menuTag({ label: 'Sale', links: [] }), 'header__nav-sale');
  assert.equal(menuTag({ label: 'Innerwear Deals', links: [{ label: 'Vests', href: '/collections/vests' }] }), 'header__deals-menu');
});

test('with no copy from Strapi the header still has search, account and cart, and the basket the words to buy', () => {
  assert.deepEqual(HEADER_FALLBACK.menu, []);
  for (const k of ['searchLabel', 'accountLabel', 'cartLabel'] as const) assert.ok(HEADER_FALLBACK[k]);
  for (const k of ['drawerTitle', 'checkoutLabel', 'removeLabel', 'totalLabel'] as const) assert.ok(BASKET_FALLBACK[k]);
});

/* The sample content and the schemas must agree, or the CMS refuses the seed on start. */
const cms = new URL('../../cms/', import.meta.url);
const seed = JSON.parse(readFileSync(new URL('seed/test-shop.json', cms), 'utf8'));
const components = Object.fromEntries(['blocks', 'shared'].flatMap((cat) => readdirSync(new URL(`src/components/${cat}/`, cms)).map((f) =>
  [`${cat}.${f.replace('.json', '')}`, JSON.parse(readFileSync(new URL(`src/components/${cat}/${f}`, cms), 'utf8'))])));
const singleSchema = (api: string) => JSON.parse(readFileSync(new URL(`src/api/${api}/content-types/${api}/schema.json`, cms), 'utf8'));

type Attr = { type: string; required?: boolean; maxLength?: number; enum?: string[]; component?: string; repeatable?: boolean; regex?: string };
function check(attrs: Record<string, Attr>, value: Record<string, unknown>, where: string) {
  for (const [k, a] of Object.entries(attrs)) if (a.required) assert.ok(value[k] !== undefined && value[k] !== null && value[k] !== '', `${where}: ${k} is required`);
  for (const [k, v] of Object.entries(value)) {
    const a = attrs[k];
    assert.ok(a, `${where}: no field ${k}`);
    if (v === null) continue;
    if (a.type === 'string' || a.type === 'text') {
      assert.equal(typeof v, 'string', `${where}.${k}`);
      if (a.maxLength) assert.ok((v as string).length <= a.maxLength, `${where}.${k} is longer than ${a.maxLength}`);
      if (a.regex) assert.match(v as string, new RegExp(a.regex), `${where}.${k}`);
      assert.doesNotMatch(v as string, /[–—]/, `${where}.${k} has a long dash`);
    }
    if (a.type === 'boolean') assert.equal(typeof v, 'boolean', `${where}.${k}`);
    if (a.type === 'enumeration') assert.ok(a.enum!.includes(v as string), `${where}: ${k}=${String(v)} is not a choice`);
    if (a.type === 'component') {
      const c = components[a.component!];
      assert.ok(c, `${where}: no component ${a.component}`);
      const list = a.repeatable ? (assert.ok(Array.isArray(v), `${where}.${k} must be a list`), v as Record<string, unknown>[]) : [v as Record<string, unknown>];
      list.forEach((x, i) => check(c.attributes, x, `${where}.${k}[${i}]`));
    }
  }
}

test('the sample shared entries only use fields the CMS has, within their limits', () => {
  for (const api of ['site-setting', 'navigation', 'footer', 'announcement', 'help-card', 'basket-wording']) {
    assert.ok(seed[api], `the seed has no ${api}`);
    check(singleSchema(api).attributes, seed[api], api);
  }
});

test('the queries ask for every list and colour the shared entries hold', () => {
  const attrs = (api: string) => singleSchema(api).attributes as Record<string, Attr>;
  const comps = (api: string) => Object.entries(attrs(api)).filter(([, a]) => a.type === 'component').map(([k]) => k);
  const q = { announcement: QUERIES.announcement, navigation: QUERIES.header, footer: QUERIES.footer, 'basket-wording': QUERIES.basket, 'help-card': QUERIES.helpCard };
  for (const [api, query] of Object.entries(q)) {
    for (const k of comps(api)) assert.ok(query.includes('populate=*') || query.includes(`populate[${k}]`), `${api}: ${k} is not asked for`);
  }
  assert.equal(comps('help-card').length, 0);
});

test('the colour field offers exactly the brand colour names the shop knows, each on a Brand colours field', async () => {
  const { readFileSync } = await import('node:fs');
  const { BRAND_COLOUR_NAMES, BRAND_COLOURS } = await import('../src/lib/blocks.ts');
  const schema = JSON.parse(readFileSync(new URL('../../cms/src/components/shared/colour.json', import.meta.url), 'utf8'));
  assert.deepEqual([...schema.attributes.brand.enum].sort(), Object.keys(BRAND_COLOUR_NAMES).sort());
  for (const field of Object.values(BRAND_COLOUR_NAMES)) assert.ok(Object.hasOwn(BRAND_COLOURS, field), field);
  assert.equal(colourValue({ brand: 'inkSoft', hex: null }), undefined); // old internal names are not choices
});
