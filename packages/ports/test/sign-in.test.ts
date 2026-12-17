import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PortsError, createPorts } from '../src/index.ts';
import { ctx, setup, SECRET } from './helpers.ts';

const reason = (r: string) => (err: unknown) => err instanceof PortsError && err.reason === r;

test('email code sign-in, then sign-out', async () => {
  const { ports, outbox } = setup();
  const sent = await ports.signIn(ctx(), { method: 'email-code', email: 'Asha@Example.com' });
  assert.equal(sent.status, 'code_sent');
  const code = sent.status === 'code_sent' ? sent.devCode! : '';
  assert.match(outbox.at(-1)!.text, new RegExp(code));
  const res = await ports.signIn(ctx(), { method: 'email-code', email: 'asha@example.com', code });
  assert.equal(res.status, 'signed_in');
  assert.equal((await ports.getCustomer(ctx()))?.email, 'asha@example.com');
  await ports.signOut(ctx());
  assert.equal(await ports.getCustomer(ctx()), null);
});

test('wrong codes run out after five tries', async () => {
  const { ports } = setup();
  const sent = await ports.signIn(ctx(), { method: 'email-code', email: 'a@example.com' });
  const good = sent.status === 'code_sent' ? sent.devCode! : '';
  const bad = good === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) await assert.rejects(ports.signIn(ctx(), { method: 'email-code', email: 'a@example.com', code: bad }), reason('code_invalid'));
  await assert.rejects(ports.signIn(ctx(), { method: 'email-code', email: 'a@example.com', code: good }), reason('too_many_tries'));
});

test('codes expire after ten minutes', async () => {
  const { ports, clock } = setup();
  const sent = await ports.signIn(ctx(), { method: 'email-code', email: 'a@example.com' });
  clock.advanceMinutes(11);
  await assert.rejects(ports.signIn(ctx(), { method: 'email-code', email: 'a@example.com', code: sent.status === 'code_sent' ? sent.devCode! : '' }), reason('code_invalid'));
});

test('guest-only shops refuse sign-in', async () => {
  const { ports } = setup({ signIn: 'none' });
  await assert.rejects(ports.signIn(ctx(), { method: 'email-code', email: 'a@example.com' }), reason('sign_in_disabled'));
});

test('the mock adapter refuses to run in live', () => {
  const base = { adapter: 'mock' as const, shopName: 'T', siteOrigin: 'http://127.0.0.1:4321', currency: 'LKR', country: 'LKA', orderPrefix: 'TST', signIn: 'none' as const, fulfilmentKinds: ['delivery' as const], secret: SECRET };
  assert.throws(() => createPorts({ ...base, environment: 'live' }), /never run in the live environment/);
  assert.ok(createPorts({ ...base, environment: 'demo' }).mock);
});

test('an unknown adapter stops at start, by name', () => {
  const base = { shopName: 'T', siteOrigin: 'http://127.0.0.1:4321', currency: 'LKR', country: 'LKA', orderPrefix: 'TST', signIn: 'none' as const, fulfilmentKinds: ['delivery' as const], secret: SECRET, environment: 'staging' as const };
  for (const adapter of ['connector', '', 'Storefront']) {
    assert.throws(() => createPorts({ ...base, adapter: adapter as 'mock' }), new RegExp(`unknown adapter ${JSON.stringify(adapter)}`));
  }
});

test('the secret must be long enough', () => {
  assert.throws(
    () => createPorts({ adapter: 'mock', environment: 'test', shopName: 'T', siteOrigin: 'http://127.0.0.1:4321', currency: 'LKR', country: 'LKA', orderPrefix: 'TST', signIn: 'none', fulfilmentKinds: ['delivery'], secret: 'short' }),
    /at least 32/,
  );
});

test('at most five codes per address per hour', async () => {
  const { ports, clock } = setup();
  for (let i = 0; i < 5; i++) await ports.signIn(ctx(), { method: 'email-code', email: 'a@example.com' });
  await assert.rejects(ports.signIn(ctx(), { method: 'email-code', email: 'a@example.com' }), reason('too_many_tries'));
  clock.advanceMinutes(61);
  assert.equal((await ports.signIn(ctx(), { method: 'email-code', email: 'a@example.com' })).status, 'code_sent');
});
