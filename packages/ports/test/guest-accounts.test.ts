import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { LIMITS, MemoryStore, PortsError } from '../src/index.ts';
import { CONTACT, ctx, readyToPay, setup, signUp, tokenOf, verifiedMember, signedUp } from './helpers.ts';

/*
 * DN-16 (corrected): guest checkout is always on, and every guest order gets an account. When a guest order is
 * confirmed it goes on the account its email already has, or on a new one made from the checkout contact (no password,
 * email not confirmed, no consent yet). An account with no password gets a setup link (single use, 7 days, only an
 * HMAC stored, at most 3 an hour); setupAccount sets the password, confirms the email, keeps the consent and signs in.
 */
const reason = (r: string, field?: string) => (err: unknown) =>
  err instanceof PortsError && err.reason === r && (field === undefined || err.field === field);
const RETURN = 'http://127.0.0.1:4321/checkout/return';
const SETUP_LINK = /http\S+\/account\/setup\?token=[A-Za-z0-9_-]{43}/;
const CONSENT = { accepted: true as const, version: '2026-11-02' };

type Env = ReturnType<typeof setup>;
const shop = () => setup({ signIn: 'password' });

/** A guest pays on the mock gateway and opens the order page (which confirms the order). */
async function guestOrder(env: Env, n: number, contact: Parameters<Env['ports']['setContact']>[1] = CONTACT) {
  const q = await readyToPay(env.ports, ctx(n), contact);
  const started = await env.ports.startPayment(ctx(n), { quoteId: q.quoteId, returnUrl: RETURN });
  const ref = (started.payment as { payload: Record<string, string> }).payload.invoiceId;
  assert.ok(env.mock.gateway.receive(env.mock.gateway.makeNotice(ref, 'paid')!));
  const order = await env.ports.getOrderStatus(started.order.orderId, { accessToken: started.accessToken });
  assert.equal(order.status, 'confirmed');
  return { started, order, open: () => env.ports.getOrderStatus(started.order.orderId, { accessToken: started.accessToken }) };
}

const setupMails = (env: Env, to = 'shopper@example.com') => env.outbox.filter((m) => m.to === to && SETUP_LINK.test(m.text));
const linkOf = (text: string) => SETUP_LINK.exec(text)![0];
const lastSetupToken = (env: Env, to?: string) => tokenOf(linkOf(setupMails(env, to).at(-1)!.text));

test('a confirmed guest order makes an account and sends one setup link, not again on retries', async () => {
  const env = shop();
  const { order, open, started } = await guestOrder(env, 1, { ...CONTACT, email: 'Shopper@Example.com' });
  assert.equal(order.accountSetupPending, true);

  const c = await env.store.getCustomerByEmail('shopper@example.com'); // kept in lower case
  assert.ok(c);
  assert.equal(c.createdFrom, 'guest-order');
  assert.equal(c.password ?? null, null);
  assert.equal(c.emailVerifiedAt, null);
  assert.equal(c.consent ?? null, null);
  assert.deepEqual([c.firstName, c.lastName, c.name, c.phone], ['Asha', 'Perera', 'Asha Perera', '+94771234567']);
  assert.equal((await env.store.getOrder(started.order.orderId))!.customerId, c.id);

  // The confirmation first, then the setup email right after it.
  const confirmation = env.outbox.findIndex((m) => m.subject.includes('confirmed'));
  assert.ok(env.outbox[confirmation].text.includes("We've made an account for you"));
  assert.equal(setupMails(env).length, 1);
  assert.ok(env.outbox.findIndex((m) => SETUP_LINK.test(m.text)) > confirmation);
  const mail = setupMails(env)[0];
  assert.ok(mail.text.includes("We've made an account for you so you can follow this order"));
  assert.ok(mail.text.includes('7 days'));
  const token = tokenOf(linkOf(mail.text));
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(await env.store.getAccountSetup(token), null); // only an HMAC is stored

  // Opening the order page again (any number of times) makes no second account and sends no second link.
  await open();
  await open();
  await env.ports.getOrderStatus(started.order.orderId, { ctx: ctx(1) });
  assert.equal(setupMails(env).length, 1);
  assert.equal(env.outbox.filter((m) => m.subject.includes('confirmed')).length, 1);
});

test('only the first guest order sends a setup link; later orders go on the same account with none', async () => {
  const env = shop();
  const first = await guestOrder(env, 1);
  const id = (await env.store.getCustomerByEmail('shopper@example.com'))!.id;
  assert.equal(setupMails(env).length, 1);
  const second = await guestOrder(env, 2, { ...CONTACT, email: 'SHOPPER@example.com' });
  assert.equal((await env.store.getOrder(second.started.order.orderId))!.customerId, id);
  assert.equal(second.order.accountSetupPending, undefined);
  assert.equal(first.order.accountSetupPending, true);
  const confirmation = env.outbox.find((m) => m.subject.includes(second.order.number))!.text;
  assert.ok(confirmation.includes('This order is in your account. To get in, ask for a link with "Forgot password": http://127.0.0.1:4321/account/reset'));
  await guestOrder(env, 3);
  assert.equal(setupMails(env).length, 1);
  // The first link sets the password; every earlier order is already in the account.
  const me = await env.ports.setupAccount(ctx(9), { token: lastSetupToken(env), password: 'long-enough-1', confirmPassword: 'long-enough-1', consent: CONSENT });
  assert.equal(me.id, id);
  assert.equal((await env.ports.getMyOrders(ctx(9))).length, 3);
});

test('a guest order by the email of a confirmed password account goes on that account without a setup link', async () => {
  const env = shop();
  const owner = await verifiedMember(env.ports, ctx(1), { email: 'shopper@example.com', mobile: '0712223333' });
  const before = env.outbox.length;
  const { order, started } = await guestOrder(env, 2);
  assert.equal(order.accountSetupPending, undefined);
  assert.equal((await env.store.getOrder(started.order.orderId))!.customerId, owner.id);
  const mails = env.outbox.slice(before);
  assert.equal(mails.filter((m) => SETUP_LINK.test(m.text)).length, 0);
  assert.ok(mails.find((m) => m.subject.includes('confirmed'))!.text.includes('Sign in to see this order in your account: http://127.0.0.1:4321/account/login'));
  // The owner sees it in their account.
  assert.deepEqual((await env.ports.getMyOrders(ctx(1))).map((o) => o.orderId), [started.order.orderId]);
});

test('a guest order by the email of an unconfirmed password account stays a guest order (that account never sees it)', async () => {
  const env = shop();
  // Someone signs up with the shopper's email and never confirms it.
  await signedUp(env.ports, ctx(1), signUp({ email: 'shopper@example.com', mobile: '0712223333', password: 'long-enough-1' }));
  const before = env.outbox.length;
  const { order, started } = await guestOrder(env, 2);
  assert.equal(order.accountSetupPending, undefined);
  const saved = (await env.store.getOrder(started.order.orderId))!;
  assert.equal(saved.customerId ?? null, null);
  assert.deepEqual(saved.guestAccount, { status: 'unconfirmed' });
  assert.deepEqual(await env.ports.getMyOrders(ctx(1)), []);
  const mails = env.outbox.slice(before);
  assert.equal(mails.filter((m) => SETUP_LINK.test(m.text)).length, 0);
  assert.ok(!mails.find((m) => m.subject.includes('confirmed'))!.text.includes('account'));
});

test('a lost or expired first link: "forgot password" sends a new setup link (at most 3 an hour)', async () => {
  const env = shop();
  await guestOrder(env, 1);
  env.clock.advanceMinutes(LIMITS.ACCOUNT_SETUP_HOURS * 60 + 1); // the first link has run out
  await assert.rejects(
    env.ports.setupAccount(ctx(8), { token: lastSetupToken(env), password: 'long-enough-1', confirmPassword: 'long-enough-1', consent: CONSENT }),
    reason('token_invalid'),
  );
  for (let i = 0; i < 4; i++) assert.equal((await env.ports.requestPasswordReset(ctx(20 + i), { login: 'shopper@example.com' })).status, 'sent');
  assert.equal(setupMails(env).length, 1 + 3); // the fourth is quietly not sent
  const me = await env.ports.setupAccount(ctx(9), { token: lastSetupToken(env), password: 'long-enough-1', confirmPassword: 'long-enough-1', consent: CONSENT });
  assert.equal(me.emailVerified, true);
});

test('link emails are limited per IP address when the site passes it', async () => {
  const env = shop();
  const from = (n: number) => ({ ...ctx(100 + n), ip: '203.0.113.7' });
  for (let i = 0; i < LIMITS.LINK_EMAILS_PER_IP_PER_HOUR; i++) await env.ports.requestPasswordReset(from(i), { login: `nobody${i}@example.com` });
  await assert.rejects(env.ports.requestPasswordReset(from(99), { login: 'x@example.com' }), reason('too_many_tries'));
  await assert.rejects(env.ports.register(from(98), signUp({ email: 'y@example.com', mobile: '0719998888', password: 'long-enough-1' })), reason('too_many_tries'));
  // Another address is not affected, and the window ends after an hour.
  await env.ports.requestPasswordReset({ ...ctx(200), ip: '198.51.100.2' }, { login: 'x@example.com' });
  env.clock.advanceMinutes(61);
  await env.ports.requestPasswordReset(from(97), { login: 'x@example.com' });
});

test('an account whose email is not confirmed (any more) cannot list or open its orders; the order link still works', async () => {
  const env = shop();
  const me = await verifiedMember(env.ports, ctx(1), { email: 'shopper@example.com', mobile: '0712223333' });
  const { started } = await guestOrder(env, 2); // goes on the confirmed account
  assert.equal((await env.ports.getMyOrders(ctx(1))).length, 1);
  assert.ok(await env.ports.getOrderStatus(started.order.orderId, { ctx: ctx(1) }));
  const c = (await env.store.getCustomer(me.id))!;
  await env.store.saveCustomer({ ...c, emailVerifiedAt: null }); // e.g. the email was changed and not confirmed yet
  assert.deepEqual(await env.ports.getMyOrders(ctx(1)), []);
  await assert.rejects(env.ports.getOrderStatus(started.order.orderId, { ctx: ctx(1) }), reason('not_found'));
  assert.ok(await env.ports.getOrderStatus(started.order.orderId, { accessToken: started.accessToken }));
});

test('emails are sent after the customers lock: a slow mail server never holds up another sign-up', async () => {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  const env = setup({ signIn: 'password', beforeSend: (m) => (m.to === 'slow@example.com' ? held : Promise.resolve()) });
  const slow = signedUp(env.ports, ctx(1), signUp({ email: 'slow@example.com', mobile: '0711111111', password: 'long-enough-1' }));
  const quick = signedUp(env.ports, ctx(2), signUp({ email: 'quick@example.com', mobile: '0712222222', password: 'long-enough-1' }));
  const first = await Promise.race([quick.then(() => 'quick'), slow.then(() => 'slow'), new Promise((r) => setTimeout(() => r('stuck'), 2000))]);
  assert.equal(first, 'quick');
  release();
  assert.ok((await slow).devLink);
});

test('setupAccount: checks the form, sets the password, confirms the email, keeps the consent and signs in', async () => {
  const env = shop();
  const { open } = await guestOrder(env, 1);
  const token = lastSetupToken(env);
  const id = (await env.store.getCustomerByEmail('shopper@example.com'))!.id;
  // Someone else signed in to the account somehow (it has no password, but the rule holds anyway).
  await env.store.saveSession({ id: ctx(7).sessionId, cartId: null, customerId: id, contact: null, fulfilmentId: null });
  // A password-less account cannot sign in: the normal answer, no hint.
  await assert.rejects(env.ports.signIn(ctx(5), { method: 'password', login: 'shopper@example.com', password: 'anything-at-all' }), reason('login_invalid'));

  const form = { token, password: 'long-enough-1', confirmPassword: 'long-enough-1', consent: CONSENT };
  await assert.rejects(env.ports.setupAccount(ctx(5), { ...form, confirmPassword: 'something-else' }), reason('invalid_input', 'confirmPassword'));
  await assert.rejects(env.ports.setupAccount(ctx(5), { ...form, consent: undefined as never }), reason('invalid_input', 'consent'));
  await assert.rejects(env.ports.setupAccount(ctx(5), { ...form, password: 'short', confirmPassword: 'short' }), reason('invalid_input', 'password'));
  await assert.rejects(env.ports.setupAccount(ctx(5), { ...form, token: 'x'.repeat(43) }), reason('token_invalid'));

  const me = await env.ports.setupAccount(ctx(5), form);
  assert.equal(me.id, id);
  assert.equal(me.emailVerified, true);
  assert.equal((await env.ports.getCustomer(ctx(5)))?.id, id); // this session is signed in
  assert.equal(await env.ports.getCustomer(ctx(7)), null); // every other session is signed out
  const c = (await env.store.getCustomer(id))!;
  assert.equal(c.password?.algo, 'scrypt');
  assert.deepEqual(c.consent, { version: '2026-11-02', acceptedAt: env.clock.now().toISOString() });
  assert.equal((await env.ports.getMyOrders(ctx(5))).length, 1);
  assert.equal((await open()).accountSetupPending, undefined); // the order page note goes away

  // Single use; and the password now signs in.
  await assert.rejects(env.ports.setupAccount(ctx(6), form), reason('token_invalid'));
  assert.equal((await env.ports.signIn(ctx(6), { method: 'password', login: 'shopper@example.com', password: 'long-enough-1' })).status, 'signed_in');
});

test('setting up ends the other setup links; a link runs out after 7 days', async () => {
  const env = shop();
  await guestOrder(env, 1);
  const older = lastSetupToken(env);
  env.clock.advanceMinutes(LIMITS.ACCOUNT_SETUP_HOURS * 60 - 1);
  const fresh = (await env.ports.requestPasswordReset(ctx(2), { login: 'shopper@example.com' })).devLink!;
  assert.match(fresh, SETUP_LINK);
  env.clock.advanceMinutes(2); // the first link is now 7 days and a minute old
  const form = { password: 'long-enough-1', confirmPassword: 'long-enough-1', consent: CONSENT };
  await assert.rejects(env.ports.setupAccount(ctx(3), { token: older, ...form }), reason('token_invalid'));

  // Two live links: using one ends the other.
  const third = (await env.ports.requestPasswordReset(ctx(2), { login: 'shopper@example.com' })).devLink!;
  await env.ports.setupAccount(ctx(3), { token: tokenOf(fresh), ...form });
  await assert.rejects(env.ports.setupAccount(ctx(4), { token: tokenOf(third), ...form }), reason('token_invalid'));
  // Once there is a password, "forgot password" sends a normal reset link again.
  const reset = (await env.ports.requestPasswordReset(ctx(2), { login: 'shopper@example.com' })).devLink!;
  assert.match(reset, /\/account\/reset\?token=/);
});

test('reset and sign-up for an account with no password: a setup link, and the same answers as always', async () => {
  const env = shop();
  await guestOrder(env, 1);
  const links = setupMails(env).length;

  // "Forgot password": the same 'sent' answer, a setup link instead of a reset link.
  const res = await env.ports.requestPasswordReset(ctx(2), { login: 'Shopper@example.com' });
  assert.equal(res.status, 'sent');
  assert.match(res.devLink!, SETUP_LINK);
  assert.equal(setupMails(env).length, links + 1);
  assert.equal(env.outbox.filter((m) => /\/account\/reset\?token=/.test(m.text)).length, 0);

  // Sign-up with that email: the same answer as a new email; the inbox is told it already has an account, with no
  // link (DC, 4 Nov: "Forgot password" gives one); the typed password is unused. (Only the mock and tests return a
  // devLink, for a new account's confirmation; a real site returns { status } for both.)
  const fresh = await env.ports.register(ctx(3), signUp({ email: 'new@example.com', mobile: '0712223333', password: 'long-enough-1' }));
  const before = env.outbox.length;
  const pending = await env.ports.register(ctx(5), signUp({ email: 'shopper@example.com', mobile: '0717778888', password: 'long-enough-1' }));
  assert.equal(pending.status, fresh.status);
  assert.equal(setupMails(env).length, links + 1, 'no setup link from a sign-up');
  const told = env.outbox.slice(before);
  assert.equal(told.length, 1);
  assert.match(told[0].text, /You already have an account/);
  assert.equal(await env.ports.getCustomer(ctx(5)), null); // not signed in to someone else's account
  assert.equal((await env.store.getCustomerByEmail('shopper@example.com'))!.password ?? null, null);
});

test('a mobile already on another account: the new account is made without a mobile', async () => {
  const env = shop();
  await signedUp(env.ports, ctx(1), signUp({ email: 'other@example.com', mobile: '077 123 4567', password: 'long-enough-1' }));
  const { started } = await guestOrder(env, 2); // CONTACT has the same mobile
  const c = (await env.store.getCustomerByEmail('shopper@example.com'))!;
  assert.equal(c.phone, null);
  assert.equal(c.createdFrom, 'guest-order');
  assert.equal((await env.store.getOrder(started.order.orderId))!.contact.phone, '+94771234567'); // the order keeps its mobile
});

test('the new account is queued for the ERP customer sync; setting it up sends emailVerified', async () => {
  const env = shop();
  await guestOrder(env, 1);
  await env.ports.flushCustomerSync();
  const id = (await env.store.getCustomerByEmail('shopper@example.com'))!.id;
  const first = env.mock.customerUpserts.filter((u) => u.customerId === id);
  assert.equal(first.length, 1);
  assert.deepEqual({ email: first[0].email, name: first[0].name, phone: first[0].phone, emailVerified: first[0].emailVerified }, {
    email: 'shopper@example.com', name: 'Asha Perera', phone: '+94771234567', emailVerified: false,
  });
  assert.ok(!JSON.stringify(env.mock.customerUpserts).includes('/account/setup'));
  await env.ports.setupAccount(ctx(2), { token: lastSetupToken(env), password: 'long-enough-1', confirmPassword: 'long-enough-1', consent: CONSENT });
  await env.ports.flushCustomerSync();
  assert.equal(env.mock.customerUpserts.filter((u) => u.customerId === id).at(-1)!.emailVerified, true);
});

test('the order never fails when making the account fails; it is not tried again', async () => {
  const env = shop();
  const save = env.store.saveCustomer.bind(env.store);
  let calls = 0;
  env.store.saveCustomer = async () => {
    calls++;
    throw new Error('disk full');
  };
  const warned: string[] = [];
  const warn = console.warn;
  console.warn = (...a: unknown[]) => void warned.push(a.join(' '));
  try {
    const { order, open, started } = await guestOrder(env, 1);
    assert.equal(order.status, 'confirmed');
    assert.equal(order.accountSetupPending, undefined);
    assert.equal(env.outbox.filter((m) => m.subject.includes('confirmed')).length, 1);
    assert.equal(setupMails(env).length, 0);
    await open();
    assert.equal(calls, 1);
    assert.equal((await env.store.getOrder(started.order.orderId))!.guestAccount?.status, 'failed');
    assert.ok(warned.some((w) => w.includes(order.number)));
    assert.ok(!warned.some((w) => w.includes('shopper@') || w.includes('Asha') || w.includes('+9477')));
  } finally {
    console.warn = warn;
    env.store.saveCustomer = save;
  }
});

test('a failed setup email is tried again on the next check; the account is made once', async () => {
  const env = shop();
  const send = env.outbox.push.bind(env.outbox);
  let failSetup = true;
  env.outbox.push = (...m) => {
    if (failSetup && SETUP_LINK.test(m[0].text)) throw new Error('smtp down');
    return send(...m);
  };
  const warn = console.warn;
  console.warn = () => {};
  try {
    const { open } = await guestOrder(env, 1);
    assert.equal(setupMails(env).length, 0);
    failSetup = false;
    await open();
    await open();
    assert.equal(setupMails(env).length, 1);
    assert.equal(env.outbox.filter((m) => m.subject.includes('confirmed')).length, 1);
  } finally {
    console.warn = warn;
  }
});

test('email-code shops make no accounts for guest orders', async () => {
  const env = setup();
  const { order } = await guestOrder(env, 1);
  assert.equal(order.accountSetupPending, undefined);
  assert.equal(await env.store.getCustomerByEmail('shopper@example.com'), null);
  await assert.rejects(env.ports.setupAccount(ctx(2), { token: 'x'.repeat(43), password: 'long-enough-1', confirmPassword: 'long-enough-1', consent: CONSENT }), reason('sign_in_disabled'));
});

test("the customer sync a confirmed guest order starts runs outside the order's lock (never on its database connection)", async () => {
  // A store that knows which lock a call runs in, the way PgStore knows the locked connection.
  const seen: (string | undefined)[] = [];
  class LockAware extends MemoryStore {
    als = new AsyncLocalStorage<string>();
    withLock<T>(name: string, fn: () => Promise<T>) { return super.withLock(name, () => this.als.run(name, fn)); }
    runOutsideLock<T>(fn: () => T) { return this.als.exit(fn); }
    async dueCustomerSyncs(now: Date, limit: number) {
      seen.push(this.als.getStore());
      return super.dueCustomerSyncs(now, limit);
    }
  }
  const env = setup({ signIn: 'password', store: new LockAware() });
  await guestOrder(env, 1);
  await env.ports.flushCustomerSync();
  assert.ok(seen.length >= 1);
  assert.deepEqual(seen.filter(Boolean), [], 'no background sync ran inside a lock');
});
