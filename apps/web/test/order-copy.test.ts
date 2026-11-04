import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ORDER_COPY, orderCopy } from '../src/lib/order-copy.ts';

test('order page words: Strapi text wins, empty or missing fields keep the default', () => {
  assert.deepEqual(orderCopy(null), ORDER_COPY); // Strapi down or the type not set up
  const w = orderCopy({ progressShipped: '  Out for delivery ', progressDelivered: '', dateSent: null, statusPaid: 42 });
  assert.equal(w.progressShipped, 'Out for delivery');
  assert.equal(w.progressDelivered, ORDER_COPY.progressDelivered);
  assert.equal(w.dateSent, ORDER_COPY.dateSent);
  assert.equal(w.statusPaid, ORDER_COPY.statusPaid);
});

test('every order page word is a Strapi field, and the seed fills each one', async () => {
  const { readFileSync } = await import('node:fs');
  const root = new URL('../../cms/', import.meta.url);
  const schema = JSON.parse(readFileSync(new URL('src/api/order-copy/content-types/order-copy/schema.json', root), 'utf8'));
  const seed = JSON.parse(readFileSync(new URL('seed/test-shop.json', root), 'utf8'));
  assert.deepEqual(Object.keys(schema.attributes).sort(), Object.keys(ORDER_COPY).sort());
  assert.deepEqual(seed['order-copy'], ORDER_COPY);
  for (const [k, v] of Object.entries(ORDER_COPY)) assert.ok(v.length <= schema.attributes[k].maxLength, `${k} is longer than Strapi allows`);
});
