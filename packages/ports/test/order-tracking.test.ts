import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTACT, ctx, readyToPay, setup, MEMBER_CONTACT, verifiedMember } from './helpers.ts';

/*
 * Order tracking: once an order is placed in the ERP, the order page, the customer's order list and the track-order
 * answer carry the ERP's progress (placed, shipped with courier and tracking number, delivered...). The mock ERP says
 * `placed`; a test sets more. The storefront adapter's side (from the feed) is in storefront.test.ts.
 */

const RETURN = 'http://127.0.0.1:4321/checkout/return';

async function placedOrder(over: Parameters<typeof setup>[0] = {}) {
  const t = setup(over);
  const q = await readyToPay(t.ports);
  const started = await t.ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  const ref = (started.payment as { payload: Record<string, string> }).payload.invoiceId;
  assert.ok(t.mock.gateway.receive(t.mock.gateway.makeNotice(ref, 'paid')!));
  const order = await t.ports.getOrderStatus(started.order.orderId, { accessToken: started.accessToken });
  assert.equal(order.status, 'confirmed');
  return { ...t, started, order };
}

const shipped = {
  state: 'shipped' as const, shippedAt: '2026-11-04T08:00:00Z', deliveredAt: null, cancelledAt: null, returnedAt: null, refundedAt: null,
  tracking: [{ courier: 'Pronto', number: 'PX123456' }], asOf: '2026-11-04T08:01:00Z',
};

test('a placed order shows the ERP progress; before payment there is none', async () => {
  const t = setup();
  const q = await readyToPay(t.ports);
  const started = await t.ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  assert.equal((await t.ports.getOrderStatus(started.order.orderId, { accessToken: started.accessToken })).progress, undefined, 'not placed yet');

  const { order } = await placedOrder();
  assert.equal(order.progress?.state, 'placed');
  assert.deepEqual(order.progress?.tracking, []);
});

test('shipped with a courier and tracking number: on the order page, the order list and the track-order answer', async () => {
  const t = await placedOrder();
  t.mock.progress.set(t.order.orderId, shipped);
  const page = await t.ports.getOrderStatus(t.order.orderId, { accessToken: t.started.accessToken });
  assert.deepEqual(page.progress, shipped);

  const local = '0' + CONTACT.phone.slice(3);
  const found = await t.ports.trackOrder(ctx(7), { number: t.order.number, mobile: local });
  assert.deepEqual(found.order.progress?.tracking, [{ courier: 'Pronto', number: 'PX123456' }]);
});

test("a signed-in customer's order list carries each order's progress", async () => {
  const t = setup({ signIn: 'password' });
  await verifiedMember(t.ports, ctx(), { email: CONTACT.email, mobile: '0771234567' });
  const q = await readyToPay(t.ports, ctx(), MEMBER_CONTACT);
  const started = await t.ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  const ref = (started.payment as { payload: Record<string, string> }).payload.invoiceId;
  assert.ok(t.mock.gateway.receive(t.mock.gateway.makeNotice(ref, 'paid')!));
  await t.ports.getOrderStatus(started.order.orderId, { accessToken: started.accessToken });
  t.mock.progress.set(started.order.orderId, { ...shipped, state: 'delivered', deliveredAt: '2026-11-05T10:00:00Z' });
  const [mine] = await t.ports.getMyOrders(ctx());
  assert.equal(mine.progress?.state, 'delivered');
});

test('when the ERP side cannot answer, the order still shows, without progress', async () => {
  const t = await placedOrder();
  t.mock.backend.orderProgress = async () => {
    throw new Error('down');
  };
  const page = await t.ports.getOrderStatus(t.order.orderId, { accessToken: t.started.accessToken });
  assert.equal(page.status, 'confirmed');
  assert.equal(page.progress, undefined);
});
