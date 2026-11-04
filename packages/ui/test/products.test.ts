// The original products tests (SC-component tests/products.test.ts), adapted: the input is the ports layer's product
// (her /catalog validation is the ports adapters' job) and money is the site's own format function.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareProductCards, STOCK_LABELS, toProductCard } from '../features/products/products.service.ts';
import type { ProductCardSource } from '../features/products/products.types.ts';

const format = (minor: number) => `Rs ${(minor / 100).toLocaleString('en-LK')}`;
const product = (changes: Partial<ProductCardSource> = {}): ProductCardSource => ({
  uid: '11111111-1111-4111-8111-111111111111', handle: 'track-jacket', title: 'Track Jacket', summary: 'Light and warm.',
  priceMinor: 399000, compareAtMinor: 799000, availability: 'in_stock',
  images: [{ url: '/images/track-jacket.jpg', alt: 'An olive jacket' }], ...changes,
});

test('maps the supplied price exactly with the site format; links to the product page', () => {
  const card = toProductCard(product(), format);
  assert.equal(card.price, 'Rs 3,990');
  assert.equal(card.comparisonPrice, 'Rs 7,990');
  assert.equal(card.href, '/products/track-jacket');
  assert.deepEqual(card.image, { src: '/images/track-jacket.jpg', alt: 'An olive jacket', width: 600, height: 600 });
});

test('missing, invalid, equal and lower comparison prices are omitted', () => {
  for (const compareAtMinor of [null, -1, 1.2, Number.NaN, 399000, 199000] as (number | null)[]) {
    assert.equal(toProductCard(product({ compareAtMinor }), format).comparisonPrice, undefined);
  }
});

test('invalid current prices are rejected rather than displayed as zero', () => {
  for (const priceMinor of [undefined, null, -1, 3.9, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1, '3990'] as unknown[]) {
    assert.throws(() => toProductCard(product({ priceMinor: priceMinor as number }), format), RangeError);
  }
  assert.equal(toProductCard(product({ priceMinor: 0, compareAtMinor: null }), format).price, 'Rs 0');
});

test('stock bands map to labels; in stock has none; unknown bands are rejected', () => {
  assert.equal(toProductCard(product(), format).stockLabel, undefined);
  for (const band of ['low', 'out', 'preorder'] as const) assert.equal(toProductCard(product({ availability: band }), format).stockLabel, STOCK_LABELS[band]);
  assert.throws(() => toProductCard(product({ availability: 'almost-out' as never }), format), TypeError);
});

test('missing media and long titles are preserved; no image means the placeholder, not an invented photo', () => {
  const title = 'Long '.repeat(50);
  const card = toProductCard(product({ title, images: [] }), format);
  assert.equal(card.title, title);
  assert.equal(card.image, undefined);
  assert.equal(toProductCard(product({ images: [{ url: '/x.jpg', alt: '' }] }), format).image?.alt, 'Track Jacket');
});

test('a product needs an id and a title; an empty list gives no cards; prepared once for a list', () => {
  assert.throws(() => toProductCard(product({ uid: ' ' }), format), TypeError);
  assert.throws(() => toProductCard(product({ title: '' }), format), TypeError);
  assert.deepEqual(prepareProductCards([], format), []);
  let calls = 0;
  const counting = (m: number) => { calls++; return format(m); };
  prepareProductCards([product(), product({ uid: 'b', handle: 'b' })], counting);
  assert.equal(calls, 4, 'price and comparison price for each of the two cards, nothing more');
});
