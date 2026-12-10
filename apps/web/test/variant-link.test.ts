import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectionFor, urlFor, type PageVariant } from '../src/components/product/selection.ts';
import { namedProperty, variantFacts, variantPath } from '../src/lib/variant-ld.ts';

const pv = (s: string, o: Record<string, string>): PageVariant => ({ u: `uid-${s}`, o, m: 'LKR 1', k: 'k', a: 'in_stock', b: true, s });
const vs = [pv('sock-white-m-1', { Colour: 'White', Size: 'M', Pack: 'Single' }), pv('sock-white-m-3', { Colour: 'White', Size: 'M', Pack: '3-pack' })];
const defaults = { Colour: 'White', Size: '', Pack: 'Single' };

test('?variant=<sku> starts with that variant chosen; an unknown or missing sku keeps the defaults', () => {
  assert.deepEqual(selectionFor(vs, 'sock-white-m-3', defaults), { Colour: 'White', Size: 'M', Pack: '3-pack' });
  assert.deepEqual(selectionFor(vs, 'no-such-sku', defaults), defaults);
  assert.deepEqual(selectionFor(vs, null, defaults), defaults);
  assert.deepEqual(selectionFor(vs, '', defaults), defaults);
});

test('the address follows the choice: ?variant=<sku> when one variant is chosen, removed otherwise, other parameters kept', () => {
  assert.equal(urlFor('https://shop.example/products/sock?added=1', vs[1]!), 'https://shop.example/products/sock?added=1&variant=sock-white-m-3');
  assert.equal(urlFor('https://shop.example/products/sock?variant=old&added=1', null), 'https://shop.example/products/sock?added=1');
  assert.equal(urlFor('https://shop.example/products/sock', null), 'https://shop.example/products/sock');
});

test("a variant's link is the product page with ?variant=<sku>, the sku encoded", () => {
  assert.equal(variantPath('co-ankle-socks', 'co-ankle-socks-white-s-m-3'), '/products/co-ankle-socks?variant=co-ankle-socks-white-s-m-3');
  assert.equal(variantPath('sock', 'a b/c&d'), '/products/sock?variant=a%20b%2Fc%26d');
});

test('JSON-LD variant facts: colour and size as before, a pack (any other option) as a PropertyValue', () => {
  assert.deepEqual(variantFacts({ Colour: 'White', Size: 'M', Pack: '3-pack' }), {
    color: 'White', size: 'M', additionalProperty: [{ '@type': 'PropertyValue', name: 'Pack', value: '3-pack' }],
  });
  assert.deepEqual(variantFacts({ Colour: 'Sand', Size: '36' }), { color: 'Sand', size: '36' });
  assert.deepEqual(variantFacts({ Pack: 'Single' }), { additionalProperty: [{ '@type': 'PropertyValue', name: 'Pack', value: 'Single' }] });
  assert.equal(namedProperty('Colour'), 'color');
  assert.equal(namedProperty('Pack'), null);
});
