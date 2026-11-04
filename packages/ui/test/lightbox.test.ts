import assert from 'node:assert/strict';
import { test } from 'node:test';
import { indexFromScroll, stepIndex } from '../features/lightbox/lightbox.service.ts';

test('lightbox: next and previous wrap round; the scroll position gives the photo shown', () => {
  assert.equal(stepIndex(0, 3, 1), 1);
  assert.equal(stepIndex(2, 3, 1), 0);
  assert.equal(stepIndex(0, 3, -1), 2);
  assert.equal(stepIndex(0, 0, 1), 0);
  assert.equal(indexFromScroll(0, 800, 3), 0);
  assert.equal(indexFromScroll(790, 800, 3), 1);
  assert.equal(indexFromScroll(5000, 800, 3), 2);
  assert.equal(indexFromScroll(100, 0, 3), 0);
});
