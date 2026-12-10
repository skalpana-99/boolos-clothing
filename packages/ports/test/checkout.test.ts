import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PortsError } from '../src/index.ts';
import { CONTACT, ctx, readyToPay, setup } from './helpers.ts';

const reason = (r: string) => (err: unknown) => err instanceof PortsError && err.reason === r;
const RETURN = 'http://127.0.0.1:4321/checkout/return';

test('quote needs a basket, contact and fulfilment', async () => {
  const { ports } = setup();
  await assert.rejects(ports.quoteCheckout(ctx()), reason('cart_empty'));
  await ports.addToCart(ctx(), { handle: 'notebook', qty: 1 });
  await assert.rejects(ports.quoteCheckout(ctx()), reason('contact_missing'));
  await ports.setContact(ctx(), CONTACT);
  await assert.rejects(ports.quoteCheckout(ctx()), reason('fulfilment_missing'));
  await assert.rejects(ports.setFulfilment(ctx(), { optionId: 'teleport' }), reason('invalid_input'));
});

test('contact details are checked', async () => {
  const { ports } = setup();
  await assert.rejects(ports.setContact(ctx(), { ...CONTACT, phone: '0771234567' }), reason('invalid_input'));
  await assert.rejects(ports.setContact(ctx(), { ...CONTACT, email: 'not-an-email' }), reason('invalid_input'));
});

test('quote prices the basket plus delivery', async () => {
  const { ports } = setup();
  const q = await readyToPay(ports);
  assert.equal(q.subtotalMinor, 900000);
  assert.equal(q.deliveryMinor, 35000);
  assert.equal(q.totalMinor, 935000);
  assert.equal(q.currency, 'LKR');
});

test('full happy path: pay, confirm, place once, new basket', async () => {
  const { ports, mock } = setup();
  const q = await readyToPay(ports);
  const started = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  assert.equal(started.order.status, 'awaiting_payment');
  assert.match(started.order.number, /^TST-\d+$/);
  assert.equal(started.payment.kind, 'sdk');
  // The basket is locked while it is being paid for.
  await assert.rejects(ports.addToCart(ctx(), { handle: 'notebook', qty: 1 }), reason('cart_closed'));

  // Still waiting: no notice yet. The return page alone proves nothing.
  assert.equal((await ports.getOrderStatus(started.order.orderId, { accessToken: started.accessToken })).status, 'awaiting_payment');

  const ref = (started.payment as { payload: Record<string, string> }).payload.invoiceId;
  assert.ok(mock.gateway.receive(mock.gateway.makeNotice(ref, 'paid')!));
  const order = await ports.getOrderStatus(started.order.orderId, { accessToken: started.accessToken });
  assert.equal(order.status, 'confirmed');
  assert.equal(mock.placed.size, 1);

  // Asking again does not place a second order.
  await ports.getOrderStatus(started.order.orderId, { ctx: ctx() });
  assert.equal(mock.placed.size, 1);

  // The shopper gets a fresh, empty basket.
  const cart = await ports.getCart(ctx());
  assert.equal(cart.lines.length, 0);
  assert.equal(cart.editable, true);
});

test('a forged or unsigned notice changes nothing', async () => {
  const { ports, mock } = setup();
  const q = await readyToPay(ports);
  const s = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  const ref = (s.payment as { payload: Record<string, string> }).payload.invoiceId;
  const notice = mock.gateway.makeNotice(ref, 'paid')!;
  assert.equal(mock.gateway.receive({ ...notice, checkValue: 'F'.repeat(128) }), false);
  assert.equal(mock.gateway.receive({ ...notice, amount: '1.00' }), false);
  assert.equal((await ports.getOrderStatus(s.order.orderId, { accessToken: s.accessToken })).status, 'awaiting_payment');
});

test('a declined payment reopens the basket', async () => {
  const { ports, mock } = setup();
  const q = await readyToPay(ports);
  const s = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  const ref = (s.payment as { payload: Record<string, string> }).payload.invoiceId;
  mock.gateway.receive(mock.gateway.makeNotice(ref, 'declined')!);
  assert.equal((await ports.getOrderStatus(s.order.orderId, { accessToken: s.accessToken })).status, 'declined');
  const cart = await ports.getCart(ctx());
  assert.equal(cart.editable, true);
  assert.equal(cart.lines.length, 1);
});

test('order pages need the access token or the same session', async () => {
  const { ports } = setup();
  const q = await readyToPay(ports);
  const s = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  await assert.rejects(ports.getOrderStatus(s.order.orderId, { accessToken: 'wrong' }), reason('not_found'));
  await assert.rejects(ports.getOrderStatus(s.order.orderId, { ctx: ctx(2) }), reason('not_found'));
  await assert.rejects(ports.getOrderStatus(s.order.orderId, {}), reason('not_found'));
});

test('an expired quote cannot be paid', async () => {
  const { ports, clock } = setup();
  const q = await readyToPay(ports);
  clock.advanceMinutes(16);
  await assert.rejects(ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN }), reason('quote_expired'));
});

test('changing the basket after the quote needs a new quote', async () => {
  const { ports } = setup();
  const q = await readyToPay(ports);
  await ports.addToCart(ctx(), { handle: 'notebook', qty: 1 });
  await assert.rejects(ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN }), reason('quote_mismatch'));
});

test('changing contact after the quote needs a new quote', async () => {
  const { ports } = setup();
  const q = await readyToPay(ports);
  await ports.setContact(ctx(), { ...CONTACT, firstName: 'Someone' });
  await assert.rejects(ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN }), reason('quote_mismatch'));
});

test('stock holds stop two baskets buying the last items', async () => {
  const { ports, clock } = setup();
  // linen-napkins has 3 sellable.
  for (const n of [1, 2]) {
    await ports.addToCart(ctx(n), { handle: 'linen-napkins', qty: 2 });
    await ports.setContact(ctx(n), CONTACT);
    await ports.setFulfilment(ctx(n), { optionId: 'pickup-main' });
  }
  await ports.quoteCheckout(ctx(1));
  await assert.rejects(ports.quoteCheckout(ctx(2)), reason('out_of_stock'));
  clock.advanceMinutes(13); // first basket's hold runs out
  await ports.quoteCheckout(ctx(2));
});

test('paid but ERP down: stays paid, placed on a later check', async () => {
  const { ports, mock } = setup();
  const q = await readyToPay(ports);
  const s = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  const ref = (s.payment as { payload: Record<string, string> }).payload.invoiceId;
  mock.gateway.receive(mock.gateway.makeNotice(ref, 'paid')!);
  mock.faults.place = true;
  assert.equal((await ports.getOrderStatus(s.order.orderId, { accessToken: s.accessToken })).status, 'paid');
  mock.faults.place = false;
  assert.equal((await ports.getOrderStatus(s.order.orderId, { accessToken: s.accessToken })).status, 'confirmed');
  assert.equal(mock.placed.size, 1);
});

test('no payment long after the hold: order expires and the basket reopens', async () => {
  const { ports, clock } = setup();
  const q = await readyToPay(ports);
  const s = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  clock.advanceMinutes(25);
  assert.equal((await ports.getOrderStatus(s.order.orderId, { accessToken: s.accessToken })).status, 'expired');
  assert.equal((await ports.getCart(ctx())).editable, true);
});

test('pickup needs no delivery address; delivery does (DC, 4 Nov)', async () => {
  const { ports } = setup();
  const { address: _, ...noDelivery } = CONTACT; // "Deliver to my billing address" unticked, delivery fields left empty
  await ports.addToCart(ctx(), { handle: 'notebook', qty: 1 });
  await ports.setContact(ctx(), noDelivery);
  await ports.setFulfilment(ctx(), { optionId: 'pickup-main' });
  const q = await ports.quoteCheckout(ctx());
  await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });

  await ports.addToCart(ctx(2), { handle: 'notebook', qty: 1 });
  await ports.setContact(ctx(2), noDelivery);
  await ports.setFulfilment(ctx(2), { optionId: 'delivery-colombo' });
  await assert.rejects(ports.quoteCheckout(ctx(2)), (e) => reason('address_missing')(e) && (e as PortsError).field === 'shipping');
});

test('ERP down at quote time gives a friendly error', async () => {
  const { ports, mock } = setup();
  await ports.addToCart(ctx(), { handle: 'notebook', qty: 1 });
  await ports.setContact(ctx(), CONTACT);
  await ports.setFulfilment(ctx(), { optionId: 'pickup-main' });
  mock.faults.quote = true;
  await assert.rejects(ports.quoteCheckout(ctx()), reason('erp_unreachable'));
});

test('a confirmed order emails the shopper once, with the secret order link', async () => {
  const { ports, mock, outbox } = setup();
  const q = await readyToPay(ports);
  const s = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  const ref = (s.payment as { payload: Record<string, string> }).payload.invoiceId;
  mock.gateway.receive(mock.gateway.makeNotice(ref, 'paid')!);
  await ports.getOrderStatus(s.order.orderId, { accessToken: s.accessToken });
  await ports.getOrderStatus(s.order.orderId, { accessToken: s.accessToken });
  const mails = outbox.filter((m) => m.subject.includes(s.order.number));
  assert.equal(mails.length, 1);
  assert.ok(mails[0].text.includes(`http://127.0.0.1:4321/orders/${s.order.orderId}?t=${s.accessToken}`));
});

test('payments only return to this site', async () => {
  const { ports } = setup();
  const q = await readyToPay(ports);
  await assert.rejects(ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: 'https://evil.example/checkout/return' }), reason('invalid_input'));
});

test('two clicks on Pay make one order', async () => {
  const { ports } = setup();
  const q = await readyToPay(ports);
  const results = await Promise.allSettled([
    ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN }),
    ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
});

test('an abandoned payment gives the basket back after the hold window', async () => {
  const { ports, clock } = setup();
  const q = await readyToPay(ports);
  await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  await assert.rejects(ports.addToCart(ctx(), { handle: 'notebook', qty: 1 }), reason('cart_closed'));
  clock.advanceMinutes(25);
  const cart = await ports.addToCart(ctx(), { handle: 'notebook', qty: 1 }); // no order page needed
  assert.equal(cart.lines.length, 2);
});

test('paid but permanently refused by the ERP: needs review, not stuck', async () => {
  const { ports, mock } = setup();
  const q = await readyToPay(ports);
  const s = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  mock.gateway.receive(mock.gateway.makeNotice((s.payment as { payload: Record<string, string> }).payload.invoiceId, 'paid')!);
  mock.faults.refusePlace = true;
  assert.equal((await ports.getOrderStatus(s.order.orderId, { accessToken: s.accessToken })).status, 'needs_review');
});

test('a payment that lands after the order expired is caught for review', async () => {
  const { ports, mock, clock } = setup();
  const q = await readyToPay(ports);
  const s = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  clock.advanceMinutes(25);
  assert.equal((await ports.getOrderStatus(s.order.orderId, { accessToken: s.accessToken })).status, 'expired');
  mock.gateway.receive(mock.gateway.makeNotice((s.payment as { payload: Record<string, string> }).payload.invoiceId, 'paid')!);
  assert.equal((await ports.getOrderStatus(s.order.orderId, { accessToken: s.accessToken })).status, 'needs_review');
});

test('a retry after a failed placement sends the same paid time', async () => {
  const { ports, mock } = setup();
  const q = await readyToPay(ports);
  const s = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  mock.gateway.receive(mock.gateway.makeNotice((s.payment as { payload: Record<string, string> }).payload.invoiceId, 'paid')!);
  const seen: string[] = [];
  const original = mock.backend.placeOrder;
  mock.backend.placeOrder = async (req) => {
    seen.push(req.payment.paidOn);
    if (seen.length === 1) throw new Error('lost reply');
    return original(req);
  };
  await ports.getOrderStatus(s.order.orderId, { accessToken: s.accessToken });
  await ports.getOrderStatus(s.order.orderId, { accessToken: s.accessToken });
  assert.equal(seen.length, 2);
  assert.equal(seen[0], seen[1]);
});

test("the ERP gets the payment's day in the shop's calendar: paid at 01:00 in Colombo is that day, not UTC's day before", async () => {
  // 2026-11-18 19:30 UTC is 2026-11-19 01:00 in Colombo (UTC+05:30).
  const { ports, mock } = setup({ start: new Date('2026-11-18T19:30:00Z') });
  const q = await readyToPay(ports);
  const s = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  mock.gateway.receive(mock.gateway.makeNotice((s.payment as { payload: Record<string, string> }).payload.invoiceId, 'paid')!);
  const seen: { paidOn: string; today?: string }[] = [];
  const original = mock.backend.placeOrder;
  mock.backend.placeOrder = async (req) => {
    seen.push({ paidOn: req.payment.paidOn, today: req.today });
    return original(req);
  };
  await ports.getOrderStatus(s.order.orderId, { accessToken: s.accessToken });
  assert.deepEqual(seen, [{ paidOn: '2026-11-19', today: '2026-11-19' }], 'a plain day, never a time and never the UTC date');
});

test('shopDay: the calendar day of a moment in a time zone', async () => {
  const { shopDay } = await import('../src/core/commerce.ts');
  assert.equal(shopDay('2026-11-18T18:29:59Z', 'Asia/Colombo'), '2026-11-18', '23:59:59 in Colombo');
  assert.equal(shopDay('2026-11-18T18:30:00Z', 'Asia/Colombo'), '2026-11-19', 'midnight in Colombo');
  assert.equal(shopDay('2026-11-19T00:00:00Z', 'Asia/Colombo'), '2026-11-19', '05:30 in Colombo');
  assert.equal(shopDay('2026-11-18T18:30:00Z', 'UTC'), '2026-11-18');
});

test('a product the ERP stops listing leaves the basket at checkout instead of blocking it', async () => {
  const { MOCK_PRODUCTS, MOCK_COLLECTIONS, MOCK_DELIVERY } = await import('../src/mock/catalog.ts');
  const products = structuredClone(MOCK_PRODUCTS);
  const { ports } = setup({ catalogue: { products, collections: MOCK_COLLECTIONS, delivery: MOCK_DELIVERY } });
  await ports.addToCart(ctx(), { handle: 'notebook', qty: 1 });
  await ports.addToCart(ctx(), { handle: 'everyday-tote', qty: 1 });
  products.splice(products.findIndex((p) => p.handle === 'notebook'), 1); // removed in the ERP
  assert.deepEqual((await ports.getCart(ctx())).lines.map((l) => l.handle), ['everyday-tote']);
  await ports.setContact(ctx(), CONTACT);
  await ports.setFulfilment(ctx(), { optionId: 'delivery-colombo' });
  const q = await ports.quoteCheckout(ctx());
  assert.deepEqual(q.lines.map((l) => l.qty), [1]);
  assert.equal((await ports.getCart(ctx())).lines.length, 1);
  // Only the removed product: the basket is empty, as the shopper already sees it.
  products.splice(products.findIndex((p) => p.handle === 'everyday-tote'), 1);
  await assert.rejects(ports.quoteCheckout(ctx()), reason('cart_empty'));
});

test('settlePending confirms a paid order and places it in the ERP with no page open', async () => {
  const { ports, mock } = setup();
  const q = await readyToPay(ports);
  const s = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  assert.deepEqual(await ports.settlePending(), { checked: 1 }); // nothing paid yet: still waiting
  mock.gateway.receive(mock.gateway.makeNotice((s.payment as { payload: Record<string, string> }).payload.invoiceId, 'paid')!);
  assert.deepEqual(await ports.settlePending(), { checked: 1 });
  assert.equal(mock.placed.size, 1);
  assert.deepEqual(await ports.settlePending(), { checked: 0 }, 'a confirmed order is not looked at again');
  assert.equal((await ports.getOrderStatus(s.order.orderId, { accessToken: s.accessToken })).status, 'confirmed');
  assert.equal((await ports.getCart(ctx())).lines.length, 0);
});

test('settlePending expires an abandoned payment, then watches it 48 hours for a late payment', async () => {
  const { ports, mock, clock } = setup();
  const q = await readyToPay(ports);
  const s = await ports.startPayment(ctx(), { quoteId: q.quoteId, returnUrl: RETURN });
  clock.advanceMinutes(25);
  await ports.settlePending();
  assert.equal((await ports.getCart(ctx())).editable, true, 'the basket is open again without the shopper coming back');
  mock.gateway.receive(mock.gateway.makeNotice((s.payment as { payload: Record<string, string> }).payload.invoiceId, 'paid')!);
  assert.deepEqual(await ports.settlePending(), { checked: 1 });
  assert.equal((await ports.getOrderStatus(s.order.orderId, { accessToken: s.accessToken })).status, 'needs_review');
});

test('settlePending leaves declined orders alone after 48 hours', async () => {
  const { ports, mock, clock } = setup();
  const s = await ports.startPayment(ctx(), { quoteId: (await readyToPay(ports)).quoteId, returnUrl: RETURN });
  mock.gateway.receive(mock.gateway.makeNotice((s.payment as { payload: Record<string, string> }).payload.invoiceId, 'declined')!);
  await ports.settlePending();
  assert.deepEqual(await ports.settlePending(), { checked: 1 }, 'a declined order is still watched for a late payment');
  clock.advanceMinutes(49 * 60);
  assert.deepEqual(await ports.settlePending(), { checked: 0 });
});

test('settlePending: a second call while one runs gets the same run', async () => {
  const { ports } = setup();
  await ports.startPayment(ctx(), { quoteId: (await readyToPay(ports)).quoteId, returnUrl: RETURN });
  const a = ports.settlePending();
  const b = ports.settlePending();
  assert.equal(a, b);
  assert.deepEqual(await a, { checked: 1 });
});

test('a started payment keeps its stock held until the order would expire, not only the quote hold', async () => {
  const { ports, clock } = setup();
  // linen-napkins has 3 sellable.
  for (const n of [1, 2]) {
    await ports.addToCart(ctx(n), { handle: 'linen-napkins', qty: 2 });
    await ports.setContact(ctx(n), CONTACT);
    await ports.setFulfilment(ctx(n), { optionId: 'pickup-main' });
  }
  const q = await ports.quoteCheckout(ctx(1));
  await ports.startPayment(ctx(1), { quoteId: q.quoteId, returnUrl: RETURN });
  clock.advanceMinutes(13); // past the quote's 12-minute hold; the shopper may still be paying
  await assert.rejects(ports.quoteCheckout(ctx(2)), reason('out_of_stock'));
  clock.advanceMinutes(12); // the order has expired now
  await ports.settlePending();
  await ports.quoteCheckout(ctx(2));
});

test('a basket left "being paid" with no order (a crash mid-way) opens again after 2 minutes', async () => {
  const { ports, store, clock } = setup();
  await readyToPay(ports);
  const c = (await store.getCart((await ports.getCart(ctx())).id))!;
  await store.saveCart({ ...c, status: 'checking_out', pendingOrderId: null, updatedAt: clock.now().toISOString() });
  await assert.rejects(ports.addToCart(ctx(), { handle: 'notebook', qty: 1 }), reason('cart_closed'), 'not while a payment may be starting');
  clock.advanceMinutes(3);
  assert.equal((await ports.getCart(ctx())).editable, true);
  assert.equal((await ports.addToCart(ctx(), { handle: 'notebook', qty: 1 })).lines.length, 2);
});
