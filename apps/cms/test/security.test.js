'use strict';

// Security fixes ported from the company template (headless-template-astro-strapi 1f7bb2e, d711097).
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { revokePublicAccess } = require('../src/public-access');
const { checkPattern, checkTarget, validateRedirect } = require('../src/plugins/redirects/server/validate');
const server = require('../config/server');
const middlewares = require('../config/middlewares');

const env = Object.assign((k, d) => d, { int: (k, d) => d, array: () => [], bool: (k, d) => d });

test('server: trusts the proxy through X-Real-IP (Strapi 5 ignores a bare proxy: true); no X-Powered-By', () => {
  assert.deepEqual(server({ env }).proxy, { koa: true, ipHeader: 'X-Real-IP', maxIpsCount: 1 });
  assert.equal(middlewares({ env }).includes('strapi::poweredBy'), false);
});

test('public role: every grant removed and sign-up turned off on start', async () => {
  const calls = { deleted: null, saved: null };
  const strapi = {
    log: { info() {}, warn() {} },
    db: { query: (uid) => (uid.endsWith('.role')
      ? { findOne: async () => ({ id: 7 }) }
      : { deleteMany: async (q) => { calls.deleted = q; return { count: 9 }; } }) },
    store: () => ({ get: async () => ({ allow_register: true, unique_email: true }), set: async (v) => { calls.saved = v; } }),
  };
  await revokePublicAccess(strapi);
  assert.deepEqual(calls.deleted, { where: { role: 7 } });
  assert.deepEqual(calls.saved, { key: 'advanced', value: { allow_register: false, unique_email: true } });

  // Already off: nothing written.
  calls.saved = null;
  strapi.store = () => ({ get: async () => ({ allow_register: false }), set: async (v) => { calls.saved = v; } });
  await revokePublicAccess(strapi);
  assert.equal(calls.saved, null);
});

test('redirect patterns: safe ones pass; lookarounds, backreferences, slow patterns and bad shapes are refused', async () => {
  for (const ok of ['/old/(.*)', '/blog/([^/]+)', '/p/([a-z0-9-]+)/?']) await assert.doesNotReject(() => checkPattern(ok), ok);
  // '/(.*)-(.*)' passes the quick check: only redos-detector (in its worker) catches it.
  for (const bad of ['old/(.*)', '/(a+)+', '/([a-z0-9]+-?)+', '/(\\w*)*', '/a(?=b)', '/(?<!x)y', '/(a)\\1', '/(', `/${'a'.repeat(200)}`, '/(.*)-(.*)']) {
    await assert.rejects(() => checkPattern(bad), { name: 'ValidationError' }, bad);
  }
});

test('redirect targets: a group can never choose the domain', () => {
  for (const ok of ['/new/$1', '/$1', 'https://new.example/$1', 'https://new.example/a?b=$1', 'https://new.example/$$1']) {
    assert.doesNotThrow(() => checkTarget(ok), ok);
  }
  for (const bad of ['https://new.example$1', 'https:///$1', 'https://$1@new.example/', '//$1', '/\\evil.test', '/\t/$1', '$1', 'docs/$1', 'javascript:alert(1)']) {
    assert.throws(() => checkTarget(bad), { name: 'ValidationError' }, bad);
  }
});

test('redirect saves: pattern rows are checked, using the stored row on update; hit counts are never checked', async () => {
  await assert.rejects(validateRedirect({ action: 'beforeCreate', params: { data: { from: '/(a+)+', to: '/x', isRegex: true } } }), { name: 'ValidationError' });
  await validateRedirect({ action: 'beforeCreate', params: { data: { from: '/(a+)+', to: '/x', isRegex: false } } });
  await validateRedirect({ action: 'beforeUpdate', params: { where: { id: 1 }, data: { hits: 3, lastHitAt: new Date() } } });
  global.strapi = { db: { query: () => ({ findOne: async () => ({ from: '/old/(.*)', isRegex: true }) }) } };
  try {
    await assert.rejects(validateRedirect({ action: 'beforeUpdate', params: { where: { id: 1 }, data: { to: 'https://x.example$1' } } }), { name: 'ValidationError' });
  } finally { delete global.strapi; }
});
