// The original related-products tests (SC-component tests/related-products.test.ts). The first three are unchanged apart
// from import paths and the card shape; the last is adapted to our cards (prepared once from ports products).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareRelatedProducts } from '../features/related-products/related-products.service.ts';
import type { RelatedProductsSelection } from '../features/related-products/related-products.types.ts';
import type { ProductCardData } from '../features/products/products.types.ts';
import { prepareProductCards } from '../features/products/products.service.ts';

const cards: ProductCardData[] = [
  { id: 'a', title: 'First', price: 'LKR 100', stockBand: 'in_stock' },
  { id: 'b', title: 'Second', price: 'LKR 200', stockBand: 'in_stock' },
  { id: 'c', title: 'Third', price: 'LKR 300', stockBand: 'in_stock' },
];

test('related selection preserves supplied order and existing card data without mutation', () => {
  const selection = { productIds: ['c', 'a'] };
  const originalCards = structuredClone(cards), originalSelection = structuredClone(selection);
  assert.deepEqual(prepareRelatedProducts(cards, selection).products, [cards[2], cards[0]]);
  assert.deepEqual(cards, originalCards);
  assert.deepEqual(selection, originalSelection);
});

test('current, repeated and unavailable IDs do not generate duplicate or fabricated cards', () => {
  assert.deepEqual(prepareRelatedProducts(cards, { productIds: ['b', 'a', 'b', 'missing', 'c'], currentProductId: 'a' }).products, [cards[1], cards[2]]);
  assert.deepEqual(prepareRelatedProducts(cards, { productIds: [] }).products, []);
  assert.deepEqual(prepareRelatedProducts(cards, { productIds: ['missing'] }).products, []);
});

test('malformed relationship input fails explicitly', () => {
  for (const value of [null, undefined, {}, { productIds: 'a' }, { productIds: [''] }, { productIds: [2] }, { productIds: [], currentProductId: false }]) {
    assert.throws(() => prepareRelatedProducts(cards, value as RelatedProductsSelection), TypeError);
  }
});

test('cards prepared once from the catalogue keep prices and stock labels; IDs not in the catalogue are skipped', () => {
  const format = (m: number) => `Rs ${m / 100}`;
  const base = { handle: 'h', title: 'T', priceMinor: 1000, compareAtMinor: null, availability: 'in_stock' as const, images: [] };
  const prepared = prepareProductCards([
    { ...base, uid: 'tee', title: 'Performance Tee', priceMinor: 199000, availability: 'low' },
    { ...base, uid: 'shirt', title: 'Oxford Shirt', priceMinor: 349000 },
  ], format);
  const result = prepareRelatedProducts(prepared, { productIds: ['not-listed', 'tee', 'shirt'] });
  assert.deepEqual(result.products.map((c) => c.title), ['Performance Tee', 'Oxford Shirt']);
  assert.deepEqual(result.products.map((c) => c.price), ['Rs 1990', 'Rs 3490']);
  assert.equal(result.products[0].stockLabel, 'Only a few left');
});
