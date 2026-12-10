'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readable, arrange, skinned } = require('../src/admin-skin');
const words = require('../src/admin-skin/comfort-outlet');

test('code names read as plain words', () => {
  assert.equal(readable('viewAllHref'), 'View all link');
  assert.equal(readable('productName'), 'Product name');
  assert.equal(readable('seo'), 'SEO');
});

test('layout follows the rows, keeps widths, splits wide rows, keeps unplaced fields at the bottom', () => {
  const cur = [[{ name: 'a', size: 6 }, { name: 'b', size: 6 }], [{ name: 'c', size: 12 }], [{ name: 'd', size: 6 }]];
  assert.deepEqual(arrange(cur, [['c'], ['b', 'a', 'missing']]), [[{ name: 'c', size: 12 }], [{ name: 'b', size: 6 }, { name: 'a', size: 6 }], [{ name: 'd', size: 6 }]]);
  assert.deepEqual(arrange(cur, [['c', 'd']]), [[{ name: 'c', size: 12 }], [{ name: 'd', size: 6 }], [{ name: 'a', size: 6 }, { name: 'b', size: 6 }]]);
});

test('skin sets names, help, list and main field; a name an editor gave an unlisted field stays; applying twice changes nothing', () => {
  const cfg = {
    settings: { mainField: 'id' },
    metadatas: { id: { edit: {}, list: { label: 'id' } }, title: { edit: { label: 'title' }, list: { label: 'title' } }, fooBar: { edit: { label: 'fooBar' } }, kept: { edit: { label: 'Mine' } } },
    layouts: { edit: [[{ name: 'fooBar', size: 6 }, { name: 'title', size: 6 }]], list: ['id'] },
  };
  const skin = { mainField: 'title', list: ['title', 'nope'], fields: { title: { label: 'Name', help: 'h' } }, layout: [['title', 'fooBar']] };
  const { next, changed } = skinned(cfg, skin);
  assert.ok(changed);
  assert.equal(next.metadatas.title.edit.label, 'Name');
  assert.equal(next.metadatas.title.edit.description, 'h');
  assert.equal(next.metadatas.fooBar.edit.label, 'Foo bar');
  assert.equal(next.metadatas.kept.edit.label, 'Mine');
  assert.equal(next.metadatas.id.list.label, 'id');
  assert.deepEqual(next.layouts.list, ['title']);
  assert.equal(next.settings.mainField, 'title');
  assert.equal(next.layouts.edit[0][0].name, 'title');
  assert.equal(skinned(next, skin).changed, false);
});

test('the shop words name only content types and components that exist', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = path.join(__dirname, '../src');
  for (const uid of Object.keys(words.types)) {
    const name = uid.split('.').pop();
    assert.ok(fs.existsSync(path.join(src, 'api', name, 'content-types', name, 'schema.json')), uid);
  }
  for (const uid of Object.keys(words.components)) {
    const [cat, name] = uid.split('.');
    assert.ok(fs.existsSync(path.join(src, 'components', cat, `${name}.json`)), uid);
  }
});

test('every field the shop words name exists on its content type or component', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = path.join(__dirname, '../src');
  const check = (file, skin, uid) => {
    const attrs = JSON.parse(fs.readFileSync(file, 'utf8')).attributes;
    const named = [...Object.keys(skin.fields ?? {}), ...(skin.layout ?? []).flat(), ...(skin.list ?? []).filter((f) => !['id', 'createdAt', 'updatedAt'].includes(f))];
    for (const f of named) assert.ok(attrs[f], `${uid}: no field "${f}"`);
  };
  for (const [uid, skin] of Object.entries(words.types)) {
    const name = uid.split('.').pop();
    check(path.join(src, 'api', name, 'content-types', name, 'schema.json'), skin, uid);
  }
  for (const [uid, skin] of Object.entries(words.components)) {
    const [cat, name] = uid.split('.');
    check(path.join(src, 'components', cat, `${name}.json`), skin, uid);
  }
});
