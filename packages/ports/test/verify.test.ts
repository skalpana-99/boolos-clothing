import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, PortsError } from '../src/index.ts';
import { CONTACT, MEMBER_CONTACT, ctx, readyToPay, setup, signUp, tokenOf, signedUp } from './helpers.ts';

/*
 * DN-15: confirm the email by a link (single use, 24 hours, only an HMAC stored), a new email starts unconfirmed,
 * the ERP sync carries emailVerified; a signed-in customer needs a confirmed email and a billing and a shipping address
 * to check out (guests unchanged).
 */
const reason = (r: string, field?: string) => (err: unknown) =>
  err instanceof PortsError && err.reason === r && (field === undefined || err.field === field);

const ASHA = signUp({ email: 'asha@example.com', mobile: '077 123 4567', password: 'correct horse' });
const HOME = { label: 'Home', name: 'Asha Perera', line1: '12 Galle Road', city: 'Colombo 3', district: 'Colombo', phone: '077 123 4567' };
const OFFICE = { label: 'Office', name: 'Asha Perera', line1: '5 Main Street', city: 'Kandy', district: 'Kandy', phone: '0712223333' };

const accounts = () => setup({ signIn: 'password' });

test('sign-up emails a confirmation link; only an HMAC of the token is stored', async () => {
  const { ports, outbox, store } = accounts();
  const me = await signedUp(ports, ctx(1), ASHA);
  assert.equal(me.emailVerified, false);
  assert.ok(me.devLink?.startsWith('http://127.0.0.1:4321/account/verify?token='));
  const mail = outbox.at(-1)!;
  assert.equal(mail.to, 'asha@example.com');
  assert.ok(mail.text.includes(me.devLink!));
  assert.ok(mail.text.includes(`${LIMITS.EMAIL_VERIFY_HOURS} hours`));
  const token = tokenOf(me.devLink!);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/); // 32 random bytes
  assert.ok(!JSON.stringify(await store.getCustomer(me.id)).includes(token));
  // The store keeps no record under the token itself.
  assert.equal(await store.getEmailVerification(token), null);
});

test('the link confirms once: in the signed-in browser, or elsewhere with the password (which signs that browser in)', async () => {
  const { ports } = accounts();
  const me = await signedUp(ports, ctx(1), ASHA);
  const token = tokenOf(me.devLink!);
  // Another browser, not signed in: the password is asked for; a wrong one is refused; nothing is confirmed.
  await assert.rejects(ports.verifyEmail(ctx(2), { token }), reason('forbidden', 'password'));
  await assert.rejects(ports.verifyEmail(ctx(2), { token, password: 'not it' }), reason('login_invalid', 'password'));
  assert.equal((await ports.getCustomer(ctx(1)))?.emailVerified, false);
  assert.equal(await ports.getCustomer(ctx(2)), null);
  // With the password: confirmed, and that browser is signed in.
  const c = await ports.verifyEmail(ctx(2), { token, password: ASHA.password });
  assert.equal(c.emailVerified, true);
  assert.equal((await ports.getCustomer(ctx(2)))?.id, me.id);
  await assert.rejects(ports.verifyEmail(ctx(1), { token }), reason('token_invalid')); // single use
  await assert.rejects(ports.verifyEmail(ctx(1), { token: 'x'.repeat(43) }), reason('token_invalid'));
  await assert.rejects(ports.verifyEmail(ctx(1), { token: 'short' }), reason('invalid_input'));
  assert.deepEqual(await ports.resendVerification(ctx(1)), { status: 'already_verified' });
});

test('the signed-in browser confirms with the link alone', async () => {
  const { ports } = accounts();
  const me = await signedUp(ports, ctx(1), ASHA);
  assert.equal((await ports.verifyEmail(ctx(1), { token: tokenOf(me.devLink!) })).emailVerified, true);
});

test('someone who signs up with another person\'s email: that person clicking the link confirms nothing', async () => {
  const { ports, outbox } = accounts();
  // The attacker signs up with the victim's email and a password of their own.
  await ports.register(ctx(1), signUp({ email: 'victim@example.com', mobile: '0771230000', password: 'attacker pass 1' }));
  const link = outbox.filter((m) => m.to === 'victim@example.com').at(-1)!.text.match(/http\S+\/account\/verify\?token=\S+/)![0];
  // The victim opens it in their own browser: refused, not confirmed, not signed in.
  await assert.rejects(ports.verifyEmail(ctx(2), { token: tokenOf(link) }), reason('forbidden', 'password'));
  assert.equal(await ports.getCustomer(ctx(2)), null);
  await ports.signIn(ctx(1), { method: 'password', login: 'victim@example.com', password: 'attacker pass 1' });
  assert.equal((await ports.getCustomer(ctx(1)))?.emailVerified, false);
  // The victim uses "Forgot password": the reset confirms the email and signs the attacker out.
  const reset = (await ports.requestPasswordReset(ctx(2), { login: 'victim@example.com' })).devLink!;
  const mine = await ports.resetPassword(ctx(2), { token: tokenOf(reset), password: 'victim pass 1' });
  assert.equal(mine.emailVerified, true);
  assert.equal(await ports.getCustomer(ctx(1)), null);
});

test('sign-up and its confirmation link: nobody is signed in until the link is opened with the password', async () => {
  const { ports } = accounts();
  const r = await ports.register(ctx(1), ASHA);
  assert.equal(await ports.getCustomer(ctx(1)), null);
  await ports.verifyEmail(ctx(1), { token: tokenOf(r.devLink!), password: ASHA.password });
  const me = await ports.getCustomer(ctx(1));
  assert.equal(me?.email, 'asha@example.com');
  assert.equal(me?.emailVerified, true);
});

test('links run out after 24 hours', async () => {
  const { ports, clock } = accounts();
  const me = await signedUp(ports, ctx(1), ASHA);
  clock.advanceMinutes(LIMITS.EMAIL_VERIFY_HOURS * 60 - 1);
  const fresh = (await ports.resendVerification(ctx(1))).devLink!;
  clock.advanceMinutes(2);
  await assert.rejects(ports.verifyEmail(ctx(1), { token: tokenOf(me.devLink!) }), reason('token_invalid'));
  assert.equal((await ports.verifyEmail(ctx(1), { token: tokenOf(fresh) })).emailVerified, true);
});

test('changing the email clears the confirmation, kills older links and sends a new one to the new address', async () => {
  const { ports, outbox } = accounts();
  const me = await signedUp(ports, ctx(1), ASHA);
  await ports.verifyEmail(ctx(1), { token: tokenOf(me.devLink!) });
  const pending = (await signedUp(ports, ctx(9), signUp({ email: 'nimal@example.com', mobile: '0777654321', password: 'battery staple' }))).devLink!;

  const before = outbox.length;
  const c = await ports.updateProfile(ctx(1), { firstName: 'Asha', lastName: 'Perera', email: 'asha.new@example.com', mobile: ASHA.mobile, currentPassword: ASHA.password });
  assert.equal(c.emailVerified, false);
  assert.equal(outbox.length, before + 1);
  const mail = outbox.at(-1)!;
  assert.equal(mail.to, 'asha.new@example.com');
  const link = mail.text.match(/http\S+\/account\/verify\?token=\S+/)![0];

  // A name-only change sends nothing and keeps the state.
  await ports.updateProfile(ctx(1), { firstName: 'Asha K', lastName: 'Perera', email: 'asha.new@example.com', mobile: ASHA.mobile });
  assert.equal(outbox.length, before + 1);
  assert.equal((await ports.verifyEmail(ctx(3), { token: tokenOf(link), password: ASHA.password })).email, 'asha.new@example.com');

  // Nimal's unused link, then a change of Nimal's email: the old link (for the old address) no longer confirms anything.
  await ports.updateProfile(ctx(9), { firstName: 'Nimal', lastName: 'Silva', email: 'nimal.new@example.com', mobile: '0777654321', currentPassword: 'battery staple' });
  await assert.rejects(ports.verifyEmail(ctx(9), { token: tokenOf(pending) }), reason('token_invalid'));
  assert.equal((await ports.getCustomer(ctx(9)))?.emailVerified, false);
});

test('"send the link again": signed-in only, at most 3 confirmation emails an hour per account (sign-up counts)', async () => {
  const { ports, outbox, clock } = accounts();
  await assert.rejects(ports.resendVerification(ctx(1)), reason('forbidden'));
  await signedUp(ports, ctx(1), ASHA); // 1
  const before = outbox.length;
  for (let i = 0; i < 2; i++) assert.equal((await ports.resendVerification(ctx(1))).status, 'sent'); // 2, 3
  await assert.rejects(ports.resendVerification(ctx(1)), reason('too_many_tries'));
  assert.equal(outbox.length - before, 2);
  clock.advanceMinutes(61);
  const again = await ports.resendVerification(ctx(1));
  assert.equal(again.status, 'sent');
  assert.equal((await ports.verifyEmail(ctx(1), { token: tokenOf(again.devLink!) })).emailVerified, true);
});

test('the ERP customer sync carries emailVerified (never the token)', async () => {
  const { ports, mock } = accounts();
  const me = await signedUp(ports, ctx(1), ASHA);
  assert.equal(mock.customerUpserts.at(-1)!.emailVerified, false);
  await ports.verifyEmail(ctx(1), { token: tokenOf(me.devLink!) });
  const sent = mock.customerUpserts.at(-1)!;
  assert.equal(sent.emailVerified, true);
  assert.equal(sent.revision, 2);
  assert.ok(!JSON.stringify(mock.customerUpserts).includes(tokenOf(me.devLink!)));
});

test('email-code sign-in confirms the email (the code proves it)', async () => {
  const { ports } = setup({ signIn: 'email-code' });
  const sent = await ports.signIn(ctx(), { method: 'email-code', email: 'a@example.com' });
  const ok = await ports.signIn(ctx(), { method: 'email-code', email: 'a@example.com', code: sent.status === 'code_sent' ? sent.devCode : '' });
  assert.equal(ok.status === 'signed_in' && ok.customer.emailVerified, true);
});

test('the dev link is only returned when dev codes are exposed (mock)', async () => {
  const { createCommerce, MemoryStore } = await import('../src/index.ts');
  const { createMockBackend } = await import('../src/mock/backend.ts');
  const mock = createMockBackend({ gatewaySecret: 'gw-secret-that-is-long-enough-1234567' });
  const ports = createCommerce({
    adapter: 'connector', backend: mock.backend, store: new MemoryStore(), mailer: { send: async () => {} }, currency: 'LKR', country: 'LKA',
    orderPrefix: 'TST', shopName: 'Test Shop', siteOrigin: 'http://127.0.0.1:4321', signIn: 'password', fulfilmentKinds: ['delivery'],
    secret: 'test-secret-that-is-long-enough-123456',
  });
  const me = await signedUp(ports, ctx(1), ASHA);
  assert.equal(me.devLink, undefined);
  assert.equal((await ports.resendVerification(ctx(1))).devLink, undefined);
});

// ---------------------------------------------------------------------------------- checkout rules (signed in)

test('an unconfirmed email cannot check out; it can sign in', async () => {
  const { ports } = accounts();
  const me = await signedUp(ports, ctx(1), ASHA);
  await ports.saveAddress(ctx(1), HOME);
  await assert.rejects(readyToPay(ports, ctx(1), MEMBER_CONTACT), reason('email_unverified'));
  await ports.signOut(ctx(1));
  assert.equal((await ports.signIn(ctx(1), { method: 'password', login: ASHA.email, password: ASHA.password })).status, 'signed_in');
  await ports.verifyEmail(ctx(1), { token: tokenOf(me.devLink!) });
  // Signing out cleared the checkout details, so they are given again.
  await ports.setContact(ctx(1), MEMBER_CONTACT);
  await ports.setFulfilment(ctx(1), { optionId: 'delivery-colombo' });
  assert.ok((await ports.quoteCheckout(ctx(1))).quoteId);
});

test('a signed-in customer needs a billing and a shipping address on the account and a billing address at checkout', async () => {
  const { ports } = accounts();
  const me = await signedUp(ports, ctx(1), ASHA);
  await ports.verifyEmail(ctx(1), { token: tokenOf(me.devLink!) });
  await assert.rejects(readyToPay(ports, ctx(1), MEMBER_CONTACT), reason('address_missing', 'billing'));
  await ports.saveAddress(ctx(1), HOME); // the first address is the default for both
  const { billingAddress: _, ...noBilling } = CONTACT;
  await ports.setContact(ctx(1), noBilling); // no billing address on the contact
  await assert.rejects(ports.quoteCheckout(ctx(1)), reason('address_missing', 'billing'));
  await ports.setContact(ctx(1), MEMBER_CONTACT);
  const q = await ports.quoteCheckout(ctx(1));
  const { order } = await ports.startPayment(ctx(1), { quoteId: q.quoteId, returnUrl: 'http://127.0.0.1:4321/checkout/return' });
  assert.equal(order.status, 'awaiting_payment');
});

test('guests need no confirmed email, but do need a billing address (DC, 4 Nov)', async () => {
  const { ports } = accounts();
  const { billingAddress: _, ...noBilling } = CONTACT;
  await assert.rejects(readyToPay(ports, ctx(4), noBilling), reason('address_missing', 'billing'));
  const q = await readyToPay(ports, ctx(5), CONTACT);
  assert.ok(q.quoteId);
});

test('a signed-in order sends the billing address to the ERP', async () => {
  const { ports, mock } = accounts();
  const me = await signedUp(ports, ctx(1), ASHA);
  await ports.verifyEmail(ctx(1), { token: tokenOf(me.devLink!) });
  await ports.saveAddress(ctx(1), HOME);
  const bill = { ...MEMBER_CONTACT, billingAddress: { name: 'Asha Perera', line1: '9 Bill Street', city: 'Kandy', postcode: '20000' } };
  const q = await readyToPay(ports, ctx(1), bill);
  const s = await ports.startPayment(ctx(1), { quoteId: q.quoteId, returnUrl: 'http://127.0.0.1:4321/checkout/return' });
  mock.gateway.receive(mock.gateway.makeNotice((s.payment as { payload: Record<string, string> }).payload.invoiceId, 'paid')!);
  assert.equal((await ports.getOrderStatus(s.order.orderId, { accessToken: s.accessToken })).status, 'confirmed');
  const placed = [...mock.placed.values()].at(-1)!;
  assert.equal(placed.billTo?.line1, '9 Bill Street');
  assert.equal(placed.shipTo?.line1, '1 Galle Road');
});

// ---------------------------------------------------------------------------------- address roles

test('address roles: the first address is the default for both; each role moves on its own', async () => {
  const { ports, mock } = accounts();
  await signedUp(ports, ctx(1), ASHA);
  const home = await ports.saveAddress(ctx(1), HOME);
  assert.deepEqual([home.defaultShipping, home.defaultBilling, home.isDefault], [true, true, true]);
  const office = await ports.saveAddress(ctx(1), { ...OFFICE, defaultBilling: true });
  assert.deepEqual([office.defaultShipping, office.defaultBilling], [false, true]);
  const roles = async () => Object.fromEntries((await ports.listAddresses(ctx(1))).map((a) => [a.label, [a.defaultShipping, a.defaultBilling]]));
  assert.deepEqual(await roles(), { Home: [true, false], Office: [false, true] });

  await ports.setDefaultAddress(ctx(1), office.id, 'shipping');
  assert.deepEqual(await roles(), { Home: [false, false], Office: [true, true] });
  await ports.setDefaultAddress(ctx(1), home.id, 'billing');
  assert.deepEqual(await roles(), { Home: [false, true], Office: [true, false] });
  await ports.setDefaultAddress(ctx(1), home.id); // both
  assert.deepEqual(await roles(), { Home: [true, true], Office: [false, false] });
  await assert.rejects(ports.setDefaultAddress(ctx(1), home.id, 'other' as never), reason('invalid_input'));

  // Deleting an address that holds a role passes the role to the oldest other one.
  await ports.setDefaultAddress(ctx(1), office.id, 'billing');
  await ports.deleteAddress(ctx(1), office.id);
  assert.deepEqual(await roles(), { Home: [true, true] });
  const sent = mock.customerUpserts.at(-1)!;
  assert.deepEqual(sent.addresses.map((a) => [a.defaultShipping, a.defaultBilling]), [[true, true]]);
});

test('addresses kept before billing existed: the old default is the default for both', async () => {
  const { ports, store } = accounts();
  const me = await signedUp(ports, ctx(1), ASHA);
  const t = '2026-10-01T00:00:00.000Z';
  const old = { customerId: me.id, label: 'Home', name: 'Asha', line1: '1 Old Road', line2: '', city: 'Colombo', district: 'Colombo', phone: '+94771234567', createdAt: t, updatedAt: t };
  await store.saveAddress({ ...old, id: 'old-1', isDefault: true });
  await store.saveAddress({ ...old, id: 'old-2', isDefault: false, line1: '2 Old Road', createdAt: '2026-10-02T00:00:00.000Z' });
  const list = await ports.listAddresses(ctx(1));
  assert.deepEqual(list.map((a) => [a.id, a.defaultShipping, a.defaultBilling]), [['old-1', true, true], ['old-2', false, false]]);
  // A later address does not take either role.
  await ports.saveAddress(ctx(1), OFFICE);
  assert.equal((await ports.listAddresses(ctx(1))).filter((a) => a.defaultBilling).length, 1);
});

test('a password reset confirms the email the link was sent to; a link to an email changed since is dead', async () => {
  const env = setup({ signIn: 'password' });
  await signedUp(env.ports, ctx(1), signUp({ email: 'reset@example.com', mobile: '0713334444', password: 'long-enough-1' }));
  const link = (await env.ports.requestPasswordReset(ctx(2), { login: 'reset@example.com' })).devLink!;
  const c = await env.ports.resetPassword(ctx(2), { token: tokenOf(link), password: 'a new password 1' });
  assert.equal(c.emailVerified, true);

  await signedUp(env.ports, ctx(3), signUp({ email: 'old@example.com', mobile: '0715556666', password: 'long-enough-1' }));
  const old = (await env.ports.requestPasswordReset(ctx(4), { login: 'old@example.com' })).devLink!;
  await env.ports.updateProfile(ctx(3), { firstName: 'Asha', lastName: 'Perera', email: 'new@example.com', mobile: '0715556666', currentPassword: 'long-enough-1' });
  // The old inbox must not get the account back.
  await assert.rejects(env.ports.resetPassword(ctx(4), { token: tokenOf(old), password: 'a new password 2' }), reason('token_invalid'));
  assert.equal((await env.ports.signIn(ctx(5), { method: 'password', login: 'new@example.com', password: 'long-enough-1' })).status, 'signed_in');
});
