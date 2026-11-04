import assert from 'node:assert/strict';
import { test } from 'node:test';
import { indexedTag } from '../features/dev-tags/dev-tags.ts';

const site = (c: string) => `shop:${c}:/`;

test('numbers a repeated item and its parts; tags off stays off', () => {
  const tag = indexedTag(site, 3)!;
  assert.equal(tag('product-card'), 'shop:product-card-3:/');
  assert.equal(tag('product-card__price'), 'shop:product-card-3__price:/');
  assert.equal(tag('cart-item__remove'), 'shop:cart-item-3__remove:/');
  assert.equal(indexedTag(undefined, 3), undefined);
});
