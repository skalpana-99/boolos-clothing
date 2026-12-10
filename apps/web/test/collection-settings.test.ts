import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { collectionCopy, type CollectionSetting } from '../src/lib/blocks.ts';

const cms = new URL('../../cms/', import.meta.url);
const read = (p: string) => JSON.parse(readFileSync(new URL(p, cms), 'utf8'));
const erp = { title: 'Vests (ERP)', description: 'From the ERP.' };
const blank: CollectionSetting = {
  collection: 'vests', title: null, intro: null, trail: null, deal: null, defaultSort: null, extraFilters: null,
  barLabel: null, barText: null, barFacts: null, tabsLabel: null, categoryTabs: null, seo: null,
};

test('a collection without settings shows the ERP name and description', () => {
  const c = collectionCopy(undefined, erp);
  assert.equal(c.title, 'Vests (ERP)');
  assert.equal(c.intro, 'From the ERP.');
  assert.equal(c.defaultSort, 'newest');
  assert.deepEqual(c.trail, []);
  assert.equal(c.bar, null);
  assert.equal(c.tabs, null);
});

test('collection settings win; an emptied intro stays empty instead of falling back to the ERP', () => {
  const c = collectionCopy({ ...blank, title: 'Vests', defaultSort: 'biggest-discount', deal: 'vests-2-for', extraFilters: true,
    trail: [{ label: 'Innerwear Deals', href: '/pages/innerwear-deals' }], seo: { metaTitle: 'Vests title', metaDescription: null } }, erp);
  assert.equal(c.title, 'Vests');
  assert.equal(c.intro, undefined);
  assert.equal(c.defaultSort, 'discount');
  assert.equal(c.dealId, 'vests-2-for');
  assert.equal(c.wideFilters, true);
  assert.equal(c.metaTitle, 'Vests title');
  assert.deepEqual(c.trail, [{ label: 'Innerwear Deals', href: '/pages/innerwear-deals' }]);
});

test('the top bar shows only with its text; tabs only with at least one category', () => {
  assert.equal(collectionCopy({ ...blank, barFacts: '{count} styles' }, erp).bar, null);
  assert.deepEqual(collectionCopy({ ...blank, barText: 'Clearing stock', barFacts: '{count} left' }, erp).bar, { label: 'Clearing stock', text: 'Clearing stock', facts: '{count} left' });
  assert.equal(collectionCopy({ ...blank, categoryTabs: [] }, erp).tabs, null);
  assert.deepEqual(collectionCopy({ ...blank, categoryTabs: [{ category: 'tops', label: 'Tops' }] }, erp).tabs, { label: 'Categories', items: [{ category: 'tops', label: 'Tops' }] });
});

test('the sample collection settings only use fields the CMS has, one per collection, without long dashes', () => {
  const schema = read('src/api/collection-setting/content-types/collection-setting/schema.json').attributes;
  const tab = read('src/components/shared/category-tab.json').attributes;
  const seed = read('seed/test-shop.json')['collection-settings'] as Record<string, unknown>[];
  assert.ok(seed.length > 0);
  assert.equal(new Set(seed.map((s) => s.collection)).size, seed.length, 'one entry per collection');
  for (const s of seed) {
    for (const [k, v] of Object.entries(s)) {
      assert.ok(schema[k], `${String(s.collection)}: no field ${k}`);
      if (schema[k].type === 'enumeration' && v !== null) assert.ok(schema[k].enum.includes(v), `${k}=${String(v)}`);
      if (typeof v === 'string' && schema[k].maxLength) assert.ok(v.length <= schema[k].maxLength, `${k} too long`);
    }
    for (const t of (s.categoryTabs as Record<string, unknown>[] | undefined) ?? []) for (const k of Object.keys(t)) assert.ok(tab[k], `tab field ${k}`);
  }
  assert.doesNotMatch(JSON.stringify(seed), /[–—]/);
});

test('Innerwear Deals is a sample page with a page header (deal count) and the deal sections', () => {
  const page = read('seed/test-shop.json').pages.find((p: { slug: string }) => p.slug === 'innerwear-deals');
  assert.deepEqual(page.blocks.map((b: { __component: string }) => b.__component), ['blocks.page-header', 'blocks.deal-sections']);
  assert.equal(page.blocks[0].showDealCount, true);
  const deals = read('src/components/blocks/deal-sections.json').attributes;
  for (const k of Object.keys(page.blocks[1])) if (k !== '__component') assert.ok(deals[k], `deal sections has no field ${k}`);
});

test('the sample category settings use fields the CMS has, one per category', () => {
  const schema = read('src/api/category-setting/content-types/category-setting/schema.json').attributes;
  const seed = read('seed/test-shop.json')['category-settings'] as Record<string, unknown>[];
  assert.ok(seed.length > 0);
  assert.equal(new Set(seed.map((s) => s.category)).size, seed.length);
  for (const s of seed) for (const k of Object.keys(s)) assert.ok(schema[k], `no field ${k}`);
});
