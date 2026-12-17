import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSiteConfig, SiteConfigError, formatMoney } from '../src/index.ts';

const base = () => ({
  id: 'test-shop',
  displayName: 'Test Shop',
  foundationVersion: '0.1.0',
  locale: { country: 'LK', currency: 'LKR', timeZone: 'Asia/Colombo', moneyFormat: 'Rs {{amount}}' },
  look: { brandKit: 'plain' },
  contact: { supportEmail: 'hello@example.com', supportPhone: null },
  commerce: {},
  environments: { demo: { preset: 'demo', adapter: 'mock' } },
  secrets: ['SESSION_SECRET'],
});

test('a good file parses and fills defaults', () => {
  const cfg = parseSiteConfig(base());
  assert.equal(cfg.commerce.guestCheckout, true);
  assert.equal(cfg.commerce.payLater, false);
  assert.equal(cfg.commerce.signIn, 'none');
  assert.equal(cfg.erp, null);
});

test('sign-in can be none, email-code or password, nothing else', () => {
  for (const signIn of ['none', 'email-code', 'password']) assert.equal(parseSiteConfig({ ...base(), commerce: { signIn } }).commerce.signIn, signIn);
  assert.throws(() => parseSiteConfig({ ...base(), commerce: { signIn: 'magic-link' } }), SiteConfigError);
});

test('unknown keys are refused', () => {
  assert.throws(() => parseSiteConfig({ ...base(), colour: 'red' }), SiteConfigError);
});

test('a top-level $comment note is allowed (JSON has no comments) and changes nothing', () => {
  const cfg = parseSiteConfig({ ...base(), $comment: 'foundationVersion and template are kept so the site can join a central system later.' });
  assert.equal(cfg.foundationVersion, '0.1.0');
  assert.throws(() => parseSiteConfig({ ...base(), $comment: 'x'.repeat(501) }), SiteConfigError);
});

test('live may not use the mock adapter', () => {
  const raw = { ...base(), environments: { live: { preset: 'live', adapter: 'mock' } } };
  assert.throws(() => parseSiteConfig(raw), /live environment cannot use the mock adapter/);
});

test('the old connector adapter is gone: only mock and storefront', () => {
  const raw = { ...base(), environments: { staging: { preset: 'staging', adapter: 'connector' } } };
  assert.throws(() => parseSiteConfig(raw), /adapter/);
});

test("the storefront adapter (the ERP team's connector) needs erp details too", () => {
  const raw = { ...base(), environments: { staging: { preset: 'staging', adapter: 'storefront' } } };
  assert.throws(() => parseSiteConfig(raw), /storefront adapter, so "erp" must be filled in/);
  const ok = parseSiteConfig({ ...raw, erp: { merchant: 'test-shop', channel: 'test-shop-web' } });
  assert.equal(ok.environments.staging?.adapter, 'storefront');
});

test('the feed sync runs every 60 seconds unless the site turns it off', () => {
  const erp = { merchant: 'test-shop', channel: 'test-shop-web' };
  assert.deepEqual(parseSiteConfig({ ...base(), erp }).erp?.feedSync, { enabled: true, intervalSeconds: 60 });
  assert.deepEqual(parseSiteConfig({ ...base(), erp: { ...erp, feedSync: { enabled: false } } }).erp?.feedSync, { enabled: false, intervalSeconds: 60 });
  assert.throws(() => parseSiteConfig({ ...base(), erp: { ...erp, feedSync: { intervalSeconds: 5 } } }), SiteConfigError);
  assert.deepEqual(parseSiteConfig({ ...base(), erp }).erp?.push, { enabled: false }, 'the push queue is off unless turned on');
  assert.throws(() => parseSiteConfig({ ...base(), erp: { ...erp, push: { enabled: true, queueUrl: 'x' } } }), SiteConfigError, 'queue settings are env, never the site file');
});

test('an environment must use its own preset', () => {
  const raw = { ...base(), environments: { staging: { preset: 'demo', adapter: 'mock' } } };
  assert.throws(() => parseSiteConfig(raw), /must use the "staging" preset/);
});

test('pay-later cannot be switched on yet', () => {
  assert.throws(() => parseSiteConfig({ ...base(), commerce: { payLater: true } }), SiteConfigError);
});

test('secret-shaped values are refused', () => {
  const raw = { ...base(), displayName: 'k3J9xQ2mZ8vR4tY7wP1sL6nB0cF5hD3gA9eU' };
  assert.throws(() => parseSiteConfig(raw), /looks like a long random string/);
  const pem = { ...base(), contact: { supportEmail: null, supportPhone: '-----BEGIN PRIVATE KEY-----' } };
  assert.throws(() => parseSiteConfig(pem), /looks like a PEM key/);
});

test('secrets are names, not values', () => {
  assert.throws(() => parseSiteConfig({ ...base(), secrets: ['session secret'] }), SiteConfigError);
});

test('money is formatted from minor units', () => {
  assert.equal(formatMoney(440000, 'Rs {{amount}}'), 'Rs 4,400.00');
  assert.equal(formatMoney(5, '{{amount}} LKR'), '0.05 LKR');
  assert.equal(formatMoney(299000, 'LKR {{amount_no_decimals}}'), 'LKR 2,990');
  assert.equal(formatMoney(99667, 'LKR {{amount_no_decimals}}'), 'LKR 997');
  assert.throws(() => formatMoney(1.5), TypeError);
});
