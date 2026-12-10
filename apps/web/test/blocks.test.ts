import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import {
  brandCss, BRAND_COLOURS, gridQuery, hoursRows, layoutBlocks, pageQuery, parseBannerLine, policyQuery, RANDOM_POOL, sizeTable, sizeTables, textBlocks, tileHref,
  type Block, type ProductGridBlock,
} from '../src/lib/blocks.ts';
import { checkContact, checkTrack } from '../src/lib/page-forms.ts';
import { shuffled, tabSeed, SHUFFLE_KEY } from '../src/lib/shuffle.ts';

const grid = (over: Partial<ProductGridBlock>): ProductGridBlock => ({
  heading: 'h', viewAllLabel: null, viewAllHref: null, choose: 'automatic', products: null, collection: null, category: null,
  onSaleOnly: null, minDiscountPercent: null, sort: null, limit: null, ...over,
});

test('an automatic grid asks the shop for its collection, category, sale rules, sort and number', () => {
  assert.deepEqual(gridQuery(grid({ collection: 'sale', sort: 'biggest-discount', limit: 8 })), { collection: 'sale', sort: 'discount', limit: 8 });
  assert.deepEqual(gridQuery(grid({ category: 'tops', onSaleOnly: true, minDiscountPercent: 30, sort: 'price-low-high', limit: 4 })),
    { productType: ['tops'], onSale: true, minDiscountPercent: 30, sort: 'price-asc', limit: 4 });
  assert.deepEqual(gridQuery(grid({})), { sort: 'newest', limit: 8 }); // nothing set: newest 8 of everything
  assert.equal(gridQuery(grid({ limit: 500 })).limit, 24); // never more than the schema allows
  assert.equal(gridQuery(grid({ sort: 'random', limit: 4 })).limit, RANDOM_POOL); // a pool for the browser to shuffle
});

test('a category tile links to its category within the block collection, unless it has its own link', () => {
  const t = { category: 'tops & tees', name: null, tone: null, image: null, imageAlt: null, href: null };
  assert.equal(tileHref(t, 'sale'), '/collections/sale?category=tops%20%26%20tees');
  assert.equal(tileHref(t, null), '/collections/all?category=tops%20%26%20tees');
  assert.equal(tileHref({ ...t, href: '/pages/x' }, 'sale'), '/pages/x');
});

test('brand colours: only #RRGGBB values reach the CSS, each on its kit variable', () => {
  assert.equal(brandCss(null), '');
  assert.equal(brandCss({ accent: '#C8102E', sale: '#667981' }), ':root{--sc-color-accent:#c8102e;--sc-color-sale:#667981}');
  for (const bad of ['red', '#fff', '#c8102e;}body{display:none', 'url(x)', '#c8102e80', 42]) {
    assert.equal(brandCss({ accent: bad }), '', `${String(bad)} must not pass`);
  }
  assert.equal(brandCss({ unknownField: '#000000' }), '');
});

test('every brand colour field in Strapi has a kit variable, and the other way round', () => {
  const schema = JSON.parse(readFileSync(new URL('../../cms/src/api/brand-setting/content-types/brand-setting/schema.json', import.meta.url), 'utf8'));
  const { swatches, ...colours } = schema.attributes; // swatches: the product colour dots (lib/swatches.ts), not a kit colour
  assert.equal(swatches.component, 'shared.swatch');
  assert.deepEqual(Object.keys(colours).sort(), Object.keys(BRAND_COLOURS).sort());
  for (const a of Object.values(colours) as { customField: string; regex: string }[]) {
    assert.equal(a.customField, 'plugin::color-picker.color');
    assert.equal(a.regex, '^#[0-9A-Fa-f]{6}$');
  }
});

test('the page query asks for every block type the Page can hold', () => {
  const schema = JSON.parse(readFileSync(new URL('../../cms/src/api/page/content-types/page/schema.json', import.meta.url), 'utf8'));
  const q = decodeURIComponent(pageQuery('home'));
  assert.match(q, /filters\[slug\]\[\$eq\]=home/);
  for (const c of schema.attributes.blocks.components) assert.ok(q.includes(`[on][${c}]`), `${c} missing from the page query`);
});

test('the sample pages and policies only use blocks and fields the CMS has, with every required field', () => {
  const cms = new URL('../../cms/', import.meta.url);
  const seed = JSON.parse(readFileSync(new URL('seed/test-shop.json', cms), 'utf8'));
  const dir = new URL('src/components/', cms);
  const read = (u: URL) => JSON.parse(readFileSync(u, 'utf8'));
  const schemas = Object.fromEntries(['blocks', 'shared'].flatMap((cat) => readdirSync(new URL(`${cat}/`, dir)).map((f) =>
    [`${cat}.${f.replace('.json', '')}`, read(new URL(`${cat}/${f}`, dir))])));
  schemas['api.page'] = read(new URL('src/api/page/content-types/page/schema.json', cms));
  schemas['api.policy'] = read(new URL('src/api/policy/content-types/policy/schema.json', cms));
  const check = (uid: string, value: Record<string, unknown>, where: string) => {
    const attrs = schemas[uid]?.attributes;
    assert.ok(attrs, `${where}: no component ${uid}`);
    for (const [k, a] of Object.entries(attrs) as [string, { required?: boolean }][]) {
      if (a.required) assert.ok(value[k] !== undefined && value[k] !== null && value[k] !== '', `${where}: ${uid} needs ${k}`);
    }
    for (const [k, v] of Object.entries(value)) {
      if (k === '__component') continue;
      const at = attrs[k];
      assert.ok(at, `${where}: ${uid} has no field ${k}`);
      if (at.type === 'enumeration' && v !== null) assert.ok(at.enum.includes(v), `${where}: ${k}=${String(v)} is not a choice`);
      if (at.type === 'component' && Array.isArray(v)) v.forEach((x, i) => check(at.component, x, `${where}.${k}[${i}]`));
      if (at.type === 'component' && v && !Array.isArray(v)) check(at.component, v as Record<string, unknown>, `${where}.${k}`);
      if (at.maxLength && typeof v === 'string') assert.ok(v.length <= at.maxLength, `${where}: ${k} is longer than ${at.maxLength}`);
      if (at.regex && typeof v === 'string') assert.match(v, new RegExp(at.regex), `${where}: ${k}`);
      if (at.type === 'dynamiczone') {
        (v as Record<string, unknown>[]).forEach((b, i) => {
          assert.ok(at.components.includes(b.__component), `${where}: a page cannot hold ${String(b.__component)}`);
          check(b.__component as string, b, `${where}[${i}]`);
        });
      }
    }
  };
  assert.doesNotMatch(JSON.stringify(seed), /[\u2013\u2014]/, 'no long dashes in shop wording');
  for (const page of seed.pages) check('api.page', page, page.slug);
  for (const policy of seed.policies) check('api.policy', policy, `policy ${policy.slug}`);
  assert.deepEqual(seed.pages.map((p: { slug: string }) => p.slug), ['home', 'about', 'faq', 'size-guide', 'contact', 'track-order', 'innerwear-deals']);
  assert.deepEqual(seed.policies.map((p: { slug: string }) => p.slug), ['refund-policy', 'shipping-policy', 'privacy-policy', 'terms-of-service']);
  const guide = seed.pages.find((p: { slug: string }) => p.slug === 'size-guide');
  assert.ok(guide.blocks.some((block: Block) => block.__component === 'blocks.rich-text'));
});

test('the policy query asks for its sections and SEO', () => {
  assert.equal(policyQuery('refund-policy'), 'filters[slug][$eq]=refund-policy&populate[sections]=true&populate[seo]=true');
});

test('text as editors type it: paragraphs, bullet and numbered lists', () => {
  assert.deepEqual(textBlocks('One\ntwo\n\n- a\n- **b**\n\n1. x\n2. [y](/y)\r\n\r\nThree'), [
    { p: 'One two' }, { ul: ['a', '**b**'] }, { ol: ['x', '[y](/y)'] }, { p: 'Three' },
  ]);
  assert.deepEqual(textBlocks('- a\nnot a list'), [{ p: '- a not a list' }]); // a list only when every line is an item
  assert.deepEqual(textBlocks('**Bold** start'), [{ p: '**Bold** start' }]);
  assert.deepEqual(textBlocks('  \n\n '), []);
});

test('a size table: the first line is the headings, | splits the cells', () => {
  const b = { productType: 'vests', heading: 'Vests', intro: null, shopLinkLabel: null, shopLinkHref: null, table: 'Size | Chest\n\nS | 86-91 \r\nM|91-97' };
  assert.deepEqual(sizeTable(b), { key: 'vests', heading: 'Vests', headers: ['Size', 'Chest'], rows: [['S', '86-91'], ['M', '91-97']] });
  assert.deepEqual(sizeTables(null), []);
});

test('opening hours lines split into days and times', () => {
  assert.deepEqual(hoursRows('Mon | 9am\n\nSun|closed | ask'), [{ term: 'Mon', def: '9am' }, { term: 'Sun', def: 'closed | ask' }]);
  assert.deepEqual(hoursRows(null), []);
});

test('a help card set beside takes the text blocks just before it into a column; tag names count by kind', () => {
  const b = (c: string, extra: object = {}) => ({ id: 1, __component: c, ...extra }) as unknown as Block;
  const shape = (blocks: Block[]) => layoutBlocks(blocks).map((r) => ('column' in r ? { column: r.column.map((c) => c.name), help: r.help.name } : r.name));
  assert.deepEqual(
    shape([b('blocks.page-header'), b('blocks.faq'), b('blocks.faq'), b('blocks.help-card', { beside: true }), b('blocks.note'), b('blocks.help-card', { beside: false })]),
    ['page-header-1', { column: ['faq-1', 'faq-2'], help: 'help-card-1' }, 'note-1', 'help-card-2'],
  );
  // Nothing to sit beside: the card stands on its own.
  assert.deepEqual(shape([b('blocks.contact-form'), b('blocks.help-card', { beside: null })]), ['contact-form-1', 'help-card-1']);
  assert.deepEqual(shape([b('blocks.banners', { banners: [{}, {}] }), b('blocks.banners', { banners: [{}] })]), ['banner-pair-1', 'banner-1']);
});

test('contact form: name, a mobile number and a message are needed; email is optional but checked', () => {
  const form = (o: Record<string, string>) => { const d = new FormData(); for (const [k, v] of Object.entries(o)) d.set(k, v); return d; };
  const ok = checkContact(form({ name: ' Ann ', mobile: '077 123 4567', message: 'Hi' }));
  assert.deepEqual([ok.sent, ok.values.name, ok.errors], [true, 'Ann', {}]);
  const bad = checkContact(form({ mobile: '12', email: 'nope' }));
  assert.equal(bad.sent, false);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['email', 'message', 'mobile', 'name']);
  assert.equal(checkContact(form({ message: 'x'.repeat(5000) })).values.message!.length, 3000);
});

test('track order: the number is upper-cased; the mobile must look like one', () => {
  const d = new FormData();
  d.set('number', ' co-10241 ');
  d.set('mobile', '+94 77 123 4567');
  assert.deepEqual(checkTrack(d), { kind: 'track', values: { number: 'CO-10241', mobile: '+94 77 123 4567' }, errors: {} });
  assert.deepEqual(Object.keys(checkTrack(new FormData()).errors).sort(), ['mobile', 'number']);
});

test('random grids: one seed gives one order, kept for 30 minutes in the tab', () => {
  const items = Array.from({ length: 12 }, (_, i) => i);
  assert.deepEqual(shuffled(items, 7), shuffled(items, 7));
  assert.notDeepEqual(shuffled(items, 7), items);
  assert.deepEqual([...shuffled(items, 7)].sort((a, b) => a - b), items); // same items, none lost

  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  const first = tabSeed(storage, 1_000_000);
  assert.equal(tabSeed(storage, 1_000_000 + 29 * 60_000), first);
  assert.ok(store.has(SHUFFLE_KEY));
  store.set(SHUFFLE_KEY, JSON.stringify({ seed: first, at: 0 }));
  assert.equal(typeof tabSeed(storage, 31 * 60_000), 'number'); // stale: a new seed is made and stored
  assert.notEqual(JSON.parse(store.get(SHUFFLE_KEY)!).at, 0);
  assert.equal(typeof tabSeed(null), 'number'); // storage blocked still works
});

test('link fields from Strapi: safe links kept, anything else dropped, everywhere in the content', async () => {
  const { cleanLinks } = await import('../src/lib/blocks.ts');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const page: { heading: string; blocks: any[] } = cleanLinks({
    title: 'Home', heading: 'javascript:not-a-link-field',
    blocks: [
      { __component: 'blocks.banners', banners: [{ href: '/collections/sale' }, { href: 'javascript:alert(1)' }, { href: ' https://wa.me/1 ' }] },
      { __component: 'blocks.product-grid', viewAllHref: '//evil.test' },
      { __component: 'blocks.contact-cards', cards: [{ linkHref: 'whatsapp:Hi there' }, { linkHref: 'data:text/html,x' }] },
      { __component: 'blocks.intro', buttons: [{ href: 'mailto:a@b.test' }, { href: 'tel:+94' }, { href: '#top' }, { href: 'JAVASCRIPT:x' }] },
    ],
  });
  assert.deepEqual(page.blocks[0].banners.map((b: { href: string | null }) => b.href), ['/collections/sale', null, 'https://wa.me/1']);
  assert.equal(page.blocks[1].viewAllHref, null);
  assert.deepEqual(page.blocks[2].cards.map((c: { linkHref: string | null }) => c.linkHref), ['whatsapp:Hi there', null]);
  assert.deepEqual(page.blocks[3].buttons.map((b: { href: string | null }) => b.href), ['mailto:a@b.test', 'tel:+94', '#top', null]);
  assert.equal(page.heading, 'javascript:not-a-link-field'); // only link fields are checked
  assert.equal(cleanLinks(null), null);
});

test('dynamic banner lines: parse inline rotating tokens while keeping static text', () => {
  assert.deepEqual(parseBannerLine('Buy {2|3|5} CO vests'), [
    { text: 'Buy ' },
    { text: '2', options: ['2', '3', '5'] },
    { text: ' CO vests' },
  ]);
  assert.deepEqual(parseBannerLine('for Just LKR {1,750|1,690|1,550} each'), [
    { text: 'for Just LKR ' },
    { text: '1,750', options: ['1,750', '1,690', '1,550'] },
    { text: ' each' },
  ]);
  assert.deepEqual(parseBannerLine('Plain headline'), [{ text: 'Plain headline' }]);
});

test('deal labels and cart nudges format per-unit prices and Refresh Packs', async () => {
  const { dealLabel } = await import('../src/lib/listing.ts');
  const { nudgeText } = await import('../src/content/cart.ts');
  const { formatMoney } = await import('@surge/site-config');
  const money = (m: number) => formatMoney(m, 'LKR {{amount_no_decimals}}');

  assert.equal(dealLabel({
    id: 'change-packs', kind: 'pack', title: 'Change Packs', headline: 'Refresh Packs from LKR 4,999',
    description: '', quantity: null, priceMinor: null, productUids: [], validFrom: null, validTo: null,
  }, money), 'Refresh Pack');

  assert.equal(dealLabel({
    id: 'underwear-briefs', kind: 'bundle', title: 'Underwear', headline: 'Buy 2 or more, LKR 1,999 each',
    description: '', quantity: 2, priceMinor: 399800,
    tiers: [{ quantity: 2, unitPriceMinor: 199900, headline: 'Buy 2 or more, LKR 1,999 each' }],
    productUids: [], validFrom: null, validTo: null,
  }, money), 'Buy 2, LKR 1,999 each');

  assert.equal(dealLabel({
    id: 'vests-tiered', kind: 'bundle', title: 'Vests', headline: 'Buy 2...',
    description: '', quantity: 2, priceMinor: 350000,
    tiers: [
      { quantity: 2, unitPriceMinor: 175000 },
      { quantity: 3, unitPriceMinor: 169000 },
      { quantity: 5, unitPriceMinor: 155000 },
    ],
    productUids: [], validFrom: null, validTo: null,
  }, money), 'Buy 2, LKR 1,750 each');

  assert.deepEqual(nudgeText({
    dealId: 'vests-tiered', title: 'Vests', quantity: 3, priceMinor: 507000, unitPriceMinor: 169000, missing: 1,
  }, money), {
    lead: 'Add 1 more to unlock',
    deal: 'Vests · Buy 3, LKR 1,690 each',
  });
});
