import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PortsError } from '../src/index.ts';
import { CONTACT, MEMBER_CONTACT, ctx, readyToPay, setup, verifiedMember } from './helpers.ts';

const reason = (r: string) => (err: unknown) => err instanceof PortsError && err.reason === r;
const RETURN = 'http://127.0.0.1:4321/checkout/return';

test('a guest tracks an order by its number and the checkout mobile, in any form', async () => {
  const { ports } = setup();
  const q = await readyToPay(ports);
  const { order } = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  const local = '0' + CONTACT.phone.slice(3); // +94771234567 -> 0771234567
  const found = await ports.trackOrder(ctx(2), { number: order.number.toLowerCase(), mobile: local });
  assert.equal(found.order.number, order.number);
  assert.match(found.order.email, /^s\*\*\*@example\.com$/);
  const page = await ports.getOrderStatus(order.orderId, { accessToken: found.accessToken });
  assert.equal(page.orderId, order.orderId);
  // Wrong mobile and unknown number get the same answer.
  await assert.rejects(ports.trackOrder(ctx(2), { number: order.number, mobile: '0779999999' }), reason('not_found'));
  await assert.rejects(ports.trackOrder(ctx(2), { number: 'TST-99999', mobile: local }), reason('not_found'));
});

test('order lookups are limited per session', async () => {
  const { ports } = setup();
  for (let i = 0; i < 10; i++) await assert.rejects(ports.trackOrder(ctx(3), { number: 'TST-1', mobile: '0771234567' }), reason('not_found'));
  await assert.rejects(ports.trackOrder(ctx(3), { number: 'TST-1', mobile: '0771234567' }), reason('too_many_tries'));
});

test('a signed-in customer sees their own orders, newest first; guests see none', async () => {
  const { ports } = setup({ signIn: 'password' });
  assert.deepEqual(await ports.getMyOrders(ctx()), []);
  await verifiedMember(ports, ctx(), { email: CONTACT.email, mobile: '0771234567' });
  const q = await readyToPay(ports, ctx(), MEMBER_CONTACT);
  const { order } = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  const mine = await ports.getMyOrders(ctx());
  assert.deepEqual(mine.map((o) => o.number), [order.number]);
  assert.deepEqual(await ports.getMyOrders(ctx(4)), []);
  // Signed in on another browser, the customer can open the order; a stranger can't.
  await ports.signIn(ctx(5), { method: 'password', login: CONTACT.email, password: 'long-enough-1' });
  assert.equal((await ports.getOrderStatus(order.orderId, { ctx: ctx(5) })).number, order.number);
  await assert.rejects(ports.getOrderStatus(order.orderId, { ctx: ctx(6) }), reason('not_found'));
});

test('one order number stops answering after 5 wrong mobiles, from any session, even for the right mobile', async () => {
  const { ports, clock } = setup();
  const q = await readyToPay(ports);
  const { order } = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  for (let i = 0; i < 5; i++) await assert.rejects(ports.trackOrder(ctx(10 + i), { number: order.number, mobile: `07700000${10 + i}` }), reason('not_found'));
  await assert.rejects(ports.trackOrder(ctx(20), { number: order.number, mobile: CONTACT.phone }), reason('not_found'));
  clock.advanceMinutes(61);
  assert.equal((await ports.trackOrder(ctx(21), { number: order.number, mobile: CONTACT.phone })).order.number, order.number);
});

test('wrong mobiles sent all at once still lock the order number (the count is taken under a lock)', async () => {
  const { ports } = setup();
  const q = await readyToPay(ports);
  const { order } = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  const tries = Array.from({ length: 20 }, (_, i) => ports.trackOrder(ctx(100 + i), { number: order.number, mobile: `07711${String(10000 + i)}` }).catch((e) => e));
  const results = await Promise.all(tries);
  assert.ok(results.every((r) => r instanceof PortsError && r.reason === 'not_found'));
  await assert.rejects(ports.trackOrder(ctx(200), { number: order.number, mobile: CONTACT.phone }), reason('not_found'));
});

test('shoppers only see the names the shop gives products: order lines and messages, never the ERP name', async () => {
  let ports!: import('../src/index.ts').Ports;
  const shown = async () => new Map((await ports.browse({})).products.map((p) => [p.uid, `Shown ${p.title}`] as [string, string]));
  ports = setup({ displayNames: shown }).ports;
  const q = await readyToPay(ports);
  const { order } = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  assert.ok(order.lines.length > 0);
  for (const l of order.lines) assert.match(l.title, /^Shown /, l.title);
  for (const l of order.lines) assert.match(l.displayTitle ?? '', /^Shown /, 'the bare display name is kept for the ERP');
  const withOptions = (await ports.browse({})).products.find((p) => p.variants?.length);
  if (withOptions) {
    await assert.rejects(ports.addToCart(ctx(9), { handle: withOptions.handle, qty: 1 }), (err: unknown) => err instanceof PortsError && err.message.includes(`Shown ${withOptions.title}`));
  }
});
