import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PortsError, normalizeMobile } from '../src/index.ts';
import { CONTACT, ctx, setup, signUp, tokenOf, signedUp } from './helpers.ts';

/*
 * Password accounts (commerce.signIn = 'password'): sign up with first and last name, email, mobile, password (twice)
 * and a consent tick; sign in with the email (mobile sign-in is off for now, DN-15); 5 wrong tries lock for 15
 * minutes; reset by an emailed single-use link that lasts 30 minutes.
 */
const reason = (r: string, field?: string) => (err: unknown) =>
  err instanceof PortsError && err.reason === r && (field === undefined || err.field === field);

const ASHA = signUp({ firstName: ' Asha ', lastName: 'Perera', email: 'Asha@Example.com', mobile: '077 123 4567', password: 'correct horse' });

function accounts(over: { mobileSignIn?: boolean } = {}) {
  const t = setup({ signIn: 'password', ...over });
  return t;
}

test('mobile numbers are kept in E.164', () => {
  assert.equal(normalizeMobile('077 123 4567'), '+94771234567');
  assert.equal(normalizeMobile('0771234567'), '+94771234567');
  assert.equal(normalizeMobile('+94 77 123 4567'), '+94771234567');
  assert.equal(normalizeMobile('94771234567'), '+94771234567');
  assert.equal(normalizeMobile('0094-77-123-4567'), '+94771234567');
  assert.equal(normalizeMobile('771234567'), '+94771234567');
  assert.equal(normalizeMobile('07712345'), null);
  assert.equal(normalizeMobile('+9477123456789'), null);
  assert.equal(normalizeMobile('hello'), null);
});

test('register signs in and keeps first and last name, email and mobile (E.164)', async () => {
  const { ports, store } = accounts();
  const c = await signedUp(ports, ctx(), ASHA);
  assert.equal(c.emailVerified, false);
  assert.deepEqual({ email: c.email, phone: c.phone, name: c.name, firstName: c.firstName, lastName: c.lastName }, {
    email: 'asha@example.com', phone: '+94771234567', name: 'Asha Perera', firstName: 'Asha', lastName: 'Perera',
  });
  assert.equal((await ports.getCustomer(ctx()))?.id, c.id);
  // The password is kept only as a salted scrypt hash.
  const rec = await store.getCustomer(c.id);
  assert.equal(rec?.password?.algo, 'scrypt');
  assert.equal(Buffer.from(rec!.password!.salt, 'base64').length, 16);
  assert.ok(!JSON.stringify(rec).includes(ASHA.password));
});

test('register refuses bad input; a taken email or mobile gets the same answer as a new one', async () => {
  const { ports, outbox, store } = accounts();
  await assert.rejects(ports.register(ctx(1), { ...ASHA, password: 'short' }), reason('invalid_input', 'password'));
  await assert.rejects(ports.register(ctx(1), { ...ASHA, mobile: '12' }), reason('invalid_input', 'mobile'));
  await assert.rejects(ports.register(ctx(1), { ...ASHA, firstName: ' ' }), reason('invalid_input', 'firstName'));
  await assert.rejects(ports.register(ctx(1), { ...ASHA, lastName: '' }), reason('invalid_input', 'lastName'));
  const fresh = await ports.register(ctx(1), ASHA);
  assert.equal(fresh.status, 'check_email');
  assert.equal(await ports.getCustomer(ctx(1)), null); // sign-up signs nobody in
  // The same email again: the same answer; the inbox is told it already has an account, with NO link in it (DC, 4 Nov:
  // sign in, or ask for a link with "Forgot password"). The password typed here is not used.
  const before = outbox.length;
  const again = await ports.register(ctx(2), { ...ASHA, mobile: '0779999999', password: 'another one 1', confirmPassword: 'another one 1' });
  assert.equal(again.status, 'check_email');
  assert.equal(await ports.getCustomer(ctx(2)), null);
  const mail = outbox.slice(before);
  assert.equal(mail.length, 1);
  assert.equal(mail[0].to, 'asha@example.com');
  assert.match(mail[0].text, /You already have an account/);
  assert.match(mail[0].text, /\/account\/login/);
  assert.match(mail[0].text, /\/account\/reset(?!\?)/, 'points to the Forgot password page');
  assert.equal(/token=/.test(mail[0].text), false, 'no reset or setup link is sent automatically');
  assert.equal(mail[0].text.includes('another one 1'), false);
  await assert.rejects(ports.signIn(ctx(2), { method: 'password', login: 'asha@example.com', password: 'another one 1' }), reason('login_invalid'));
  // A taken mobile: the same answer; the new account is made without it.
  const other = await ports.register(ctx(3), { ...ASHA, email: 'other@example.com', mobile: '+94771234567' });
  assert.equal(other.status, 'check_email');
  assert.equal((await store.getCustomerByEmail('other@example.com'))!.phone, null);
});

test('register needs the password twice, the same, and the consent tick', async () => {
  const { ports, store } = accounts();
  await assert.rejects(ports.register(ctx(1), { ...ASHA, confirmPassword: 'correct horsE' }), reason('invalid_input', 'confirmPassword'));
  const { consent: _c, ...noConsent } = ASHA;
  await assert.rejects(ports.register(ctx(1), noConsent as typeof ASHA), reason('invalid_input', 'consent'));
  await assert.rejects(ports.register(ctx(1), { ...ASHA, consent: { accepted: false, version: '2026-11-02' } } as never), reason('invalid_input', 'consent'));
  await assert.rejects(ports.register(ctx(1), { ...ASHA, consent: { accepted: true, version: '' } }), reason('invalid_input', 'consent'));
  assert.equal(await store.getCustomerByEmail('asha@example.com'), null); // nothing was made
  // The consent is kept with the wording version and the time it was given.
  const c = await signedUp(ports, ctx(1), ASHA);
  assert.deepEqual((await store.getCustomer(c.id))?.consent, { version: '2026-11-02', acceptedAt: '2026-10-28T10:00:00.000Z' });
});

test('sign in by email; a mobile login gets the same answer as a wrong password (mobile sign-in is off)', async () => {
  const { ports } = accounts();
  await signedUp(ports, ctx(1), ASHA);
  await ports.signOut(ctx(1));
  assert.equal(await ports.getCustomer(ctx(1)), null);

  const byEmail = await ports.signIn(ctx(2), { method: 'password', login: ' ASHA@example.com ', password: ASHA.password });
  assert.equal(byEmail.status, 'signed_in');
  const errOf = (p: Promise<unknown>) => p.then(() => null, (e: PortsError) => ({ reason: e.reason, status: e.status, message: e.message }));
  const byMobile = await errOf(ports.signIn(ctx(3), { method: 'password', login: '077 123 4567', password: ASHA.password }));
  const wrong = await errOf(ports.signIn(ctx(3), { method: 'password', login: 'asha@example.com', password: 'not it at all' }));
  assert.equal(byMobile?.reason, 'login_invalid');
  assert.deepEqual(byMobile, wrong);
  assert.equal(await ports.getCustomer(ctx(3)), null);
});

test('with the mobile sign-in switch on, the mobile signs in in local or international form', async () => {
  const { ports } = accounts({ mobileSignIn: true });
  await signedUp(ports, ctx(1), ASHA);
  const byLocal = await ports.signIn(ctx(3), { method: 'password', login: '077 123 4567', password: ASHA.password });
  assert.equal(byLocal.status === 'signed_in' && byLocal.customer.phone, '+94771234567');
  await ports.signIn(ctx(4), { method: 'password', login: '+94771234567', password: ASHA.password });
  assert.equal((await ports.getCustomer(ctx(4)))?.email, 'asha@example.com');
});

test('unknown account and wrong password get the same answer', async () => {
  const { ports } = accounts();
  await signedUp(ports, ctx(1), ASHA);
  const errOf = (p: Promise<unknown>) => p.then(() => null, (e: PortsError) => ({ reason: e.reason, status: e.status, message: e.message }));
  const wrong = await errOf(ports.signIn(ctx(2), { method: 'password', login: 'asha@example.com', password: 'not it at all' }));
  const unknown = await errOf(ports.signIn(ctx(2), { method: 'password', login: 'nobody@example.com', password: 'not it at all' }));
  const unknownMobile = await errOf(ports.signIn(ctx(2), { method: 'password', login: '0770000000', password: 'not it at all' }));
  assert.equal(wrong?.reason, 'login_invalid');
  assert.deepEqual(unknown, wrong);
  assert.deepEqual(unknownMobile, wrong);
});

test('five wrong passwords lock password sign-in for 15 minutes, for email and mobile alike (switch on)', async () => {
  const { ports, clock } = accounts({ mobileSignIn: true });
  await signedUp(ports, ctx(1), ASHA);
  const bad = (login: string) => ports.signIn(ctx(2), { method: 'password', login, password: 'wrong password' });
  for (let i = 0; i < 3; i++) await assert.rejects(bad('asha@example.com'), reason('login_invalid'));
  for (let i = 0; i < 2; i++) await assert.rejects(bad('0771234567'), reason('login_invalid')); // same account, other login
  const good = () => ports.signIn(ctx(2), { method: 'password', login: 'asha@example.com', password: ASHA.password });
  await assert.rejects(good(), reason('too_many_tries'));
  clock.advanceMinutes(14);
  await assert.rejects(good(), reason('too_many_tries'));
  clock.advanceMinutes(2);
  assert.equal((await good()).status, 'signed_in');
});

test('unknown logins lock the same way (no telling them apart by the lock)', async () => {
  const { ports } = accounts();
  const bad = () => ports.signIn(ctx(), { method: 'password', login: 'ghost@example.com', password: 'whatever1' });
  for (let i = 0; i < 5; i++) await assert.rejects(bad(), reason('login_invalid'));
  await assert.rejects(bad(), reason('too_many_tries'));
});

test('reset: the link is emailed, works once, and signs in with the new password', async () => {
  const { ports, outbox } = accounts();
  await signedUp(ports, ctx(1), ASHA);
  await ports.signOut(ctx(1));
  const before = outbox.length;
  assert.deepEqual(await ports.requestPasswordReset(ctx(2), { login: '077 123 4567' }), { status: 'sent' }); // mobile: nothing mailed
  assert.equal(outbox.length, before);
  const res = await ports.requestPasswordReset(ctx(2), { login: 'asha@example.com' });
  assert.equal(res.status, 'sent');
  assert.ok(res.devLink?.startsWith('http://127.0.0.1:4321/account/reset?token='));
  const mail = outbox.at(-1)!;
  assert.equal(mail.to, 'asha@example.com');
  assert.ok(mail.text.includes(res.devLink!));
  const token = tokenOf(res.devLink!);

  const c = await ports.resetPassword(ctx(2), { token, password: 'a brand new one' });
  assert.equal((await ports.getCustomer(ctx(2)))?.id, c.id);
  await assert.rejects(ports.resetPassword(ctx(3), { token, password: 'and another one' }), reason('token_invalid')); // single use
  await assert.rejects(ports.signIn(ctx(4), { method: 'password', login: 'asha@example.com', password: ASHA.password }), reason('login_invalid'));
  assert.equal((await ports.signIn(ctx(4), { method: 'password', login: 'asha@example.com', password: 'a brand new one' })).status, 'signed_in');
});

test('reset links run out after 30 minutes; older links die when the password changes', async () => {
  const { ports, clock } = accounts();
  await signedUp(ports, ctx(1), ASHA);
  const first = tokenOf((await ports.requestPasswordReset(ctx(1), { login: 'asha@example.com' })).devLink!);
  clock.advanceMinutes(31);
  await assert.rejects(ports.resetPassword(ctx(1), { token: first, password: 'new password 1' }), reason('token_invalid'));

  const a = tokenOf((await ports.requestPasswordReset(ctx(1), { login: 'asha@example.com' })).devLink!);
  clock.advanceMinutes(1);
  const b = tokenOf((await ports.requestPasswordReset(ctx(1), { login: 'asha@example.com' })).devLink!);
  await ports.resetPassword(ctx(1), { token: b, password: 'new password 2' });
  await assert.rejects(ports.resetPassword(ctx(1), { token: a, password: 'new password 3' }), reason('token_invalid'));
  await assert.rejects(ports.resetPassword(ctx(1), { token: 'x'.repeat(43), password: 'new password 3' }), reason('token_invalid'));
});

test('a reset ends a lock from wrong tries', async () => {
  const { ports } = accounts();
  await signedUp(ports, ctx(1), ASHA);
  for (let i = 0; i < 5; i++) await assert.rejects(ports.signIn(ctx(2), { method: 'password', login: 'asha@example.com', password: 'wrong one!' }));
  const token = tokenOf((await ports.requestPasswordReset(ctx(2), { login: 'asha@example.com' })).devLink!);
  await ports.resetPassword(ctx(2), { token, password: 'fresh password' });
  assert.equal((await ports.signIn(ctx(3), { method: 'password', login: 'asha@example.com', password: 'fresh password' })).status, 'signed_in');
});

test('reset requests never reveal whether an account exists', async () => {
  const { ports, outbox } = accounts();
  await signedUp(ports, ctx(1), ASHA);
  const before = outbox.length;
  const unknown = await ports.requestPasswordReset(ctx(2), { login: 'nobody@example.com' });
  const unknownMobile = await ports.requestPasswordReset(ctx(2), { login: '0770000000' });
  const junk = await ports.requestPasswordReset(ctx(2), { login: 'not a login' });
  for (const r of [unknown, unknownMobile, junk]) assert.deepEqual(r, { status: 'sent' });
  assert.equal(outbox.length, before); // nothing mailed
});

test('register and reset requests are rate limited per session; reset emails are capped per account', async () => {
  const { ports, outbox, clock } = accounts();
  for (let i = 0; i < 5; i++) await signedUp(ports, ctx(1), { ...ASHA, email: `a${i}@example.com`, mobile: `077000000${i}` });
  const before0 = outbox.length;
  await assert.rejects(ports.register(ctx(1), { ...ASHA, email: 'a9@example.com', mobile: '0770000009' }), reason('too_many_tries'));

  for (let i = 0; i < 5; i++) await ports.requestPasswordReset(ctx(2), { login: 'nobody@example.com' });
  await assert.rejects(ports.requestPasswordReset(ctx(2), { login: 'nobody@example.com' }), reason('too_many_tries'));
  clock.advanceMinutes(61);
  assert.equal((await ports.requestPasswordReset(ctx(2), { login: 'nobody@example.com' })).status, 'sent');

  assert.equal(outbox.length, before0);
  // Many sessions asking for one account: at most 3 emails an hour, and the answer never changes.
  const before = outbox.length;
  for (let i = 0; i < 5; i++) assert.equal((await ports.requestPasswordReset(ctx(10 + i), { login: 'a0@example.com' })).status, 'sent');
  assert.equal(outbox.length - before, 3);
});

test('password calls are refused on email-code and guest-only shops; email-code still works', async () => {
  const code = setup({ signIn: 'email-code' }).ports;
  await assert.rejects(code.register(ctx(), ASHA), reason('sign_in_disabled'));
  await assert.rejects(code.signIn(ctx(), { method: 'password', login: 'a@example.com', password: 'whatever1' }), reason('sign_in_disabled'));
  const sent = await code.signIn(ctx(), { method: 'email-code', email: 'a@example.com' });
  assert.equal(sent.status, 'code_sent');
  const ok = await code.signIn(ctx(), { method: 'email-code', email: 'a@example.com', code: sent.status === 'code_sent' ? sent.devCode : '' });
  assert.equal(ok.status, 'signed_in');

  const none = setup({ signIn: 'none' }).ports;
  await assert.rejects(none.requestPasswordReset(ctx(), { login: 'a@example.com' }), reason('sign_in_disabled'));
  const pw = accounts().ports;
  await assert.rejects(pw.signIn(ctx(), { method: 'email-code', email: 'a@example.com' }), reason('sign_in_disabled'));
});

test('a password reset signs the account out everywhere else', async () => {
  const { ports } = accounts();
  await signedUp(ports, ctx(1), ASHA); // browser 1 stays signed in (say, someone who got in)
  await ports.signIn(ctx(2), { method: 'password', login: ASHA.email, password: ASHA.password }); // browser 2
  const res = await ports.requestPasswordReset(ctx(3), { login: ASHA.email });
  await ports.resetPassword(ctx(3), { token: tokenOf(res.devLink!), password: 'a brand new one' });
  assert.ok(await ports.getCustomer(ctx(3)));
  assert.equal(await ports.getCustomer(ctx(1)), null);
  assert.equal(await ports.getCustomer(ctx(2)), null);
});

test('sign-up with the email of an account a guest order made: the same answer and email, still no link', async () => {
  const { ports, outbox, store } = accounts();
  const t = new Date().toISOString();
  await store.saveCustomer({ id: 'c-guest', email: 'guest@example.com', firstName: 'G', lastName: 'Uest', name: 'G Uest', phone: null,
    password: null, createdAt: t, consent: null, emailVerifiedAt: null, createdFrom: 'guest-order' } as never);
  const before = outbox.length;
  const r = await ports.register(ctx(4), { ...ASHA, email: 'guest@example.com', mobile: '0778888888' });
  assert.equal(r.status, 'check_email');
  const mail = outbox.slice(before);
  assert.equal(mail.length, 1);
  assert.match(mail[0].text, /You already have an account/);
  assert.equal(/token=/.test(mail[0].text), false);
  assert.equal((await store.getCustomer('c-guest'))?.password, null, 'the password typed at sign-up is not used');
});

test('signing out also forgets the checkout contact and delivery choice', async () => {
  const { ports, store } = accounts();
  await signedUp(ports, ctx(1), ASHA);
  await ports.setContact(ctx(1), CONTACT);
  await ports.setFulfilment(ctx(1), { optionId: 'pickup-main' });
  assert.equal((await store.getSession(ctx(1).sessionId))?.fulfilmentId, 'pickup-main');
  await ports.signOut(ctx(1));
  assert.equal(await ports.getContact(ctx(1)), null);
  assert.equal((await store.getSession(ctx(1).sessionId))?.fulfilmentId, null);
});
