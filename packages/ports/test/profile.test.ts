import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, PortsError } from '../src/index.ts';
import { ctx, setup, signUp, signedUp as signUpAndIn } from './helpers.ts';

/*
 * Profile update, change password, saved addresses, and the customer sync to the ERP (an outbox: saved here first,
 * sent at once, queued with a growing wait when the ERP is down, never with password data).
 */
const reason = (r: string, field?: string) => (err: unknown) =>
  err instanceof PortsError && err.reason === r && (field === undefined || err.field === field);

const ASHA = { name: 'Asha Perera', ...signUp({ email: 'asha@example.com', mobile: '077 123 4567', password: 'correct horse' }) };
const NIMAL = signUp({ firstName: 'Nimal', lastName: 'Silva', email: 'nimal@example.com', mobile: '077 765 4321', password: 'battery staple' });
const { name: _n, ...ASHA_SIGN_UP } = ASHA;
const HOME = { label: 'Home', name: 'Asha Perera', line1: '12 Galle Road', line2: 'Near the temple', city: 'Colombo 3', district: 'Colombo', phone: '077 123 4567' };
const OFFICE = { label: 'Office', name: 'Asha Perera', line1: '5 Main Street', city: 'Kandy', district: 'Kandy', phone: '0712223333' };

async function signedUp() {
  const t = setup({ signIn: 'password' });
  const me = await signUpAndIn(t.ports, ctx(1), ASHA_SIGN_UP);
  return { ...t, me };
}

test('the name can always change; first and last name follow it', async () => {
  const { ports } = await signedUp();
  const c = await ports.updateProfile(ctx(1), { name: '  Asha   Kumari Perera ', email: ASHA.email, mobile: ASHA.mobile });
  assert.deepEqual({ name: c.name, firstName: c.firstName, lastName: c.lastName }, { name: 'Asha Kumari Perera', firstName: 'Asha', lastName: 'Kumari Perera' });
  assert.equal((await ports.getCustomer(ctx(1)))?.name, 'Asha Kumari Perera');
});

test('first and last name can be given apart (as at sign-up)', async () => {
  const { ports } = await signedUp();
  const c = await ports.updateProfile(ctx(1), { firstName: ' Asha  Kumari ', lastName: 'Perera', email: ASHA.email, mobile: ASHA.mobile });
  assert.deepEqual({ name: c.name, firstName: c.firstName, lastName: c.lastName }, { name: 'Asha Kumari Perera', firstName: 'Asha Kumari', lastName: 'Perera' });
  await assert.rejects(ports.updateProfile(ctx(1), { firstName: 'Asha', email: ASHA.email, mobile: ASHA.mobile }), reason('invalid_input', 'firstName'));
});

test('profile and addresses need a signed-in customer', async () => {
  const { ports } = await signedUp();
  await ports.signOut(ctx(1));
  await assert.rejects(ports.updateProfile(ctx(1), { name: 'X', email: ASHA.email, mobile: ASHA.mobile }), reason('forbidden'));
  await assert.rejects(ports.changePassword(ctx(1), { currentPassword: ASHA.password, newPassword: 'another one' }), reason('forbidden'));
  await assert.rejects(ports.listAddresses(ctx(2)), reason('forbidden'));
  await assert.rejects(ports.saveAddress(ctx(2), HOME), reason('forbidden'));
  await assert.rejects(ports.deleteAddress(ctx(2), 'x'), reason('forbidden'));
  await assert.rejects(ports.setDefaultAddress(ctx(2), 'x'), reason('forbidden'));
});

test('a new email or mobile needs the current password; a wrong one counts toward the lock', async () => {
  const { ports } = await signedUp();
  const change = { name: ASHA.name, email: 'asha.new@example.com', mobile: ASHA.mobile };
  await assert.rejects(ports.updateProfile(ctx(1), change), reason('invalid_input', 'currentPassword'));
  await assert.rejects(ports.updateProfile(ctx(1), { ...change, currentPassword: 'not my password' }), reason('login_invalid', 'currentPassword'));
  assert.equal((await ports.getCustomer(ctx(1)))?.email, 'asha@example.com'); // unchanged

  const c = await ports.updateProfile(ctx(1), { ...change, email: 'Asha.New@Example.com', mobile: '+94 77 999 8888', currentPassword: ASHA.password });
  assert.deepEqual({ email: c.email, phone: c.phone }, { email: 'asha.new@example.com', phone: '+94779998888' });
  // The new email signs in; the old one no longer does.
  assert.equal((await ports.signIn(ctx(2), { method: 'password', login: 'asha.new@example.com', password: ASHA.password })).status, 'signed_in');
  await assert.rejects(ports.signIn(ctx(3), { method: 'password', login: 'asha@example.com', password: ASHA.password }), reason('login_invalid'));
});

test('wrong current passwords on the profile lock password sign-in like wrong sign-ins do', async () => {
  const { ports } = await signedUp();
  for (let i = 0; i < 5; i++) {
    await assert.rejects(ports.updateProfile(ctx(1), { name: ASHA.name, email: 'x@example.com', mobile: ASHA.mobile, currentPassword: 'wrong guess' }), reason('login_invalid'));
  }
  await assert.rejects(ports.updateProfile(ctx(1), { name: ASHA.name, email: 'x@example.com', mobile: ASHA.mobile, currentPassword: ASHA.password }), reason('too_many_tries'));
  await assert.rejects(ports.signIn(ctx(2), { method: 'password', login: ASHA.email, password: ASHA.password }), reason('too_many_tries'));
});

test('a new email or mobile must not belong to another account', async () => {
  const { ports } = await signedUp();
  await signUpAndIn(ports, ctx(2), NIMAL);
  await assert.rejects(ports.updateProfile(ctx(1), { name: ASHA.name, email: NIMAL.email, mobile: ASHA.mobile, currentPassword: ASHA.password }), reason('account_exists', 'email'));
  await assert.rejects(ports.updateProfile(ctx(1), { name: ASHA.name, email: ASHA.email, mobile: '0777654321', currentPassword: ASHA.password }), reason('account_exists', 'mobile'));
  await assert.rejects(ports.updateProfile(ctx(1), { name: ASHA.name, email: ASHA.email, mobile: '12345' }), reason('invalid_input', 'mobile'));
});

test('change password: needs the current one, keeps the minimum length, and kills older reset links', async () => {
  const { ports, clock } = await signedUp();
  const link = (await ports.requestPasswordReset(ctx(1), { login: ASHA.email })).devLink!;
  clock.advanceMinutes(1);
  await assert.rejects(ports.changePassword(ctx(1), { currentPassword: 'nope nope', newPassword: 'a new password' }), reason('login_invalid', 'currentPassword'));
  await assert.rejects(ports.changePassword(ctx(1), { currentPassword: ASHA.password, newPassword: 'short' }), reason('invalid_input', 'newPassword'));
  await ports.changePassword(ctx(1), { currentPassword: ASHA.password, newPassword: 'a new password' });
  await assert.rejects(ports.signIn(ctx(2), { method: 'password', login: ASHA.email, password: ASHA.password }), reason('login_invalid'));
  assert.equal((await ports.signIn(ctx(2), { method: 'password', login: ASHA.email, password: 'a new password' })).status, 'signed_in');
  const token = new URL(link).searchParams.get('token')!;
  await assert.rejects(ports.resetPassword(ctx(3), { token, password: 'reset password' }), reason('token_invalid'));
});

test('addresses: add, edit, the first is the default, set default, delete moves the default', async () => {
  const { ports } = await signedUp();
  assert.deepEqual(await ports.listAddresses(ctx(1)), []);
  const home = await ports.saveAddress(ctx(1), HOME);
  assert.equal(home.isDefault, true);
  assert.equal(home.phone, '+94771234567');
  assert.equal(home.label, 'Home');
  const office = await ports.saveAddress(ctx(1), OFFICE);
  assert.equal(office.isDefault, false);
  assert.equal(office.line2, '');

  await ports.setDefaultAddress(ctx(1), office.id);
  let list = await ports.listAddresses(ctx(1));
  assert.deepEqual(list.map((a) => [a.label, a.isDefault]), [['Office', true], ['Home', false]]);

  const edited = await ports.saveAddress(ctx(1), { ...HOME, id: home.id, line1: '14 Galle Road', label: '' });
  assert.equal(edited.line1, '14 Galle Road');
  assert.equal(edited.label, null);
  assert.equal(edited.isDefault, false); // editing does not move the default

  await ports.saveAddress(ctx(1), { ...HOME, id: home.id, isDefault: true });
  list = await ports.listAddresses(ctx(1));
  assert.equal(list.filter((a) => a.isDefault).length, 1);
  assert.equal(list[0].id, home.id);

  await ports.deleteAddress(ctx(1), home.id);
  list = await ports.listAddresses(ctx(1));
  assert.deepEqual(list.map((a) => [a.id, a.isDefault]), [[office.id, true]]);
  await assert.rejects(ports.saveAddress(ctx(1), { ...HOME, phone: '123' }), reason('invalid_input', 'phone'));
  await assert.rejects(ports.saveAddress(ctx(1), { ...HOME, line1: '' }), reason('invalid_input', 'line1'));
});

test(`at most ${LIMITS.MAX_ADDRESSES} addresses`, async () => {
  const { ports } = await signedUp();
  for (let i = 0; i < LIMITS.MAX_ADDRESSES; i++) await ports.saveAddress(ctx(1), { ...HOME, line1: `${i} Galle Road` });
  await assert.rejects(ports.saveAddress(ctx(1), HOME), reason('address_book_full'));
  const first = (await ports.listAddresses(ctx(1)))[0];
  await ports.saveAddress(ctx(1), { ...HOME, id: first.id, city: 'Dehiwala' }); // editing still works when full
});

test("a customer can't see or touch another customer's addresses", async () => {
  const { ports } = await signedUp();
  const home = await ports.saveAddress(ctx(1), HOME);
  await signUpAndIn(ports, ctx(2), NIMAL);
  assert.deepEqual(await ports.listAddresses(ctx(2)), []);
  await assert.rejects(ports.saveAddress(ctx(2), { ...OFFICE, id: home.id }), reason('not_found'));
  await assert.rejects(ports.deleteAddress(ctx(2), home.id), reason('not_found'));
  await assert.rejects(ports.setDefaultAddress(ctx(2), home.id), reason('not_found'));
  assert.equal((await ports.listAddresses(ctx(1)))[0].line1, HOME.line1);
});

test('every change is sent to the ERP customer: profile and addresses only, never password data', async () => {
  const { ports, mock, store, me } = await signedUp();
  assert.equal(mock.customerUpserts.length, 1); // register made the ERP Customer
  await ports.saveAddress(ctx(1), HOME);
  await ports.updateProfile(ctx(1), { name: 'Asha K Perera', email: ASHA.email, mobile: ASHA.mobile });
  await ports.changePassword(ctx(1), { currentPassword: ASHA.password, newPassword: 'a new password' }); // not synced

  assert.equal(mock.customerUpserts.length, 3);
  const last = mock.customerUpserts.at(-1)!;
  const { erpRef, ...sent } = last;
  assert.deepEqual(Object.keys(sent).sort(), ['addresses', 'customerId', 'editedAt', 'email', 'emailVerified', 'name', 'phone', 'revision']);
  assert.match(String(sent.editedAt), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/); // when the change was made on the site
  assert.deepEqual(Object.keys(sent.addresses[0]).sort(), ['city', 'defaultBilling', 'defaultShipping', 'district', 'id', 'isDefault', 'label', 'line1', 'line2', 'name', 'phone']);
  assert.deepEqual({ customerId: sent.customerId, name: sent.name, email: sent.email, phone: sent.phone, revision: sent.revision, emailVerified: sent.emailVerified }, {
    customerId: me.id, name: 'Asha K Perera', email: 'asha@example.com', phone: '+94771234567', revision: 3, emailVerified: false,
  });
  assert.equal(sent.addresses[0].line1, HOME.line1);
  const wire = JSON.stringify(mock.customerUpserts);
  for (const secret of [ASHA.password, 'a new password', 'scrypt', 'salt', 'hash', 'passwordChangedAt', 'resetSentAt', 'token', 'verifySentAt', 'consent']) assert.ok(!wire.includes(secret), secret);

  // The ERP's answer is kept on the customer (the same ERP Customer every time).
  assert.ok(mock.customerUpserts.every((u) => u.erpRef === erpRef));
  assert.match(erpRef, /^CUST-MOCK-\d{5}$/);
  assert.equal((await store.getCustomer(me.id))?.erpRef, erpRef);
  assert.equal((await store.getCustomerSync(me.id))?.dueAt, null); // nothing waiting
});

test('ERP down: the change still saves, stays queued with a growing wait, and a later flush delivers it', async () => {
  const { ports, mock, store, clock, me } = await signedUp();
  const before = mock.customerUpserts.length;
  mock.faults.customer = true;
  const c = await ports.updateProfile(ctx(1), { name: 'Asha Offline', email: ASHA.email, mobile: ASHA.mobile });
  assert.equal(c.name, 'Asha Offline'); // the shopper is not held up by the ERP
  await ports.saveAddress(ctx(1), HOME);
  assert.equal(mock.customerUpserts.length, before);
  const queued = (await store.getCustomerSync(me.id))!;
  assert.equal(queued.sentRevision < queued.revision, true);
  assert.equal(queued.attempts, 2);
  assert.equal(queued.lastError, 'erp_unreachable');
  assert.equal(new Date(queued.dueAt!).getTime() - clock.now().getTime(), 60_000); // 30 s, then 60 s

  // Not due yet: nothing is tried.
  assert.deepEqual(await ports.flushCustomerSync(), { attempted: 0, delivered: 0, failed: 0 });
  clock.advanceMinutes(2);
  assert.deepEqual(await ports.flushCustomerSync(), { attempted: 1, delivered: 0, failed: 1 }); // still down
  assert.equal((await store.getCustomerSync(me.id))!.attempts, 3);

  mock.faults.customer = false;
  clock.advanceMinutes(5);
  assert.deepEqual(await ports.flushCustomerSync(), { attempted: 1, delivered: 1, failed: 0 });
  const sent = mock.customerUpserts.at(-1)!;
  assert.equal(sent.name, 'Asha Offline');
  assert.equal(sent.addresses.length, 1); // the latest state, in one upsert
  const done = (await store.getCustomerSync(me.id))!;
  assert.deepEqual({ dueAt: done.dueAt, attempts: done.attempts, caughtUp: done.sentRevision === done.revision }, { dueAt: null, attempts: 0, caughtUp: true });
  assert.deepEqual(await ports.flushCustomerSync(), { attempted: 0, delivered: 0, failed: 0 });
});

test("ERP back: the shopper's next account change sends everything", async () => {
  const { ports, mock } = await signedUp();
  mock.faults.customer = true;
  await ports.saveAddress(ctx(1), HOME);
  mock.faults.customer = false;
  await ports.saveAddress(ctx(1), OFFICE);
  const sent = mock.customerUpserts.at(-1)!;
  assert.deepEqual(sent.addresses.map((a) => a.label), ['Home', 'Office']);
});

test('changing the password signs the account out of other browsers, not this one', async () => {
  const { ports } = setup({ signIn: 'password' });
  await signUpAndIn(ports, ctx(1), signUp({ email: 'asha@example.com', mobile: '0771234567', password: 'correct horse' }));
  await ports.signIn(ctx(2), { method: 'password', login: 'asha@example.com', password: 'correct horse' });
  await ports.changePassword(ctx(1), { currentPassword: 'correct horse', newPassword: 'a brand new one' });
  assert.ok(await ports.getCustomer(ctx(1)));
  assert.equal(await ports.getCustomer(ctx(2)), null);
});
