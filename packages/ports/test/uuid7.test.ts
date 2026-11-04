import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isUuidv7, uuidv7 } from '../src/core/uuid7.ts';
import { ctx, readyToPay, setup } from './helpers.ts';

test('uuidv7 has version 7, variant 10 and the time in its first 48 bits', () => {
  const at = Date.UTC(2026, 10, 3, 12, 0, 0);
  const id = uuidv7(at);
  assert.ok(isUuidv7(id), id);
  assert.equal(parseInt(id.replace(/-/g, '').slice(0, 12), 16), at);
  assert.notEqual(uuidv7(at), id, 'random bits differ');
  assert.ok(uuidv7(at) < uuidv7(at + 1), 'later ids sort after earlier ones');
  assert.equal(isUuidv7('3b6167b5-6e6f-4980-b724-53127540085e'), false, 'a v4 is not a v7');
});

test('a new order id is a UUIDv7 (the ERP connector keys its order ledger on one)', async () => {
  const { ports } = setup();
  const q = await readyToPay(ports);
  const started = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: 'http://127.0.0.1:4321/checkout/return' });
  assert.ok(isUuidv7(started.order.orderId), started.order.orderId);
});
