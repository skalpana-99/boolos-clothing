import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PortsError } from '@surge/ports';
import { orderMissing } from '../src/lib/checkout.ts';

test('the payment return page says "not found" only for not_found; anything else keeps checking', () => {
  assert.equal(orderMissing(new PortsError('not_found', 'Order not found.', 404)), true);
  assert.equal(orderMissing(new PortsError('erp_unreachable', 'Down.', 503)), false);
  assert.equal(orderMissing(new Error('database connection lost')), false);
});
