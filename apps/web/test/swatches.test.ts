import assert from 'node:assert/strict';
import { test } from 'node:test';
import { swatchesFrom, withSwatch } from '../src/lib/swatches.ts';

test("a colour gets Strapi's swatch by name (any case); the ERP's own swatch wins; an unknown colour stays without", () => {
  const map = new Map([['navy', '#1f2a44']]);
  assert.deepEqual(withSwatch({ value: 'Navy' }, map), { value: 'Navy', swatch: '#1f2a44' });
  assert.deepEqual(withSwatch({ value: ' navy ' }, map), { value: ' navy ', swatch: '#1f2a44' });
  assert.deepEqual(withSwatch({ value: 'Navy', swatch: '#000000' }, map), { value: 'Navy', swatch: '#000000' });
  assert.deepEqual(withSwatch({ value: 'Olive' }, map), { value: 'Olive' });
});

test('the swatch list keeps only a name with a #RRGGBB', () => {
  assert.deepEqual([...swatchesFrom([{ name: 'Navy', hex: '#1F2A44' }, { name: 'Bad', hex: 'red' }, { name: '', hex: '#000000' }, null])], [['navy', '#1f2a44']]);
  assert.equal(swatchesFrom(undefined).size, 0);
});
