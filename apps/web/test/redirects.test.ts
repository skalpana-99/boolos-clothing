import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanRedirects, findRedirect } from '../src/lib/redirects.ts';

test('redirects: bad rows are dropped; an unknown status becomes 301', () => {
  const rows = cleanRedirects([
    { from: '/old', to: '/new', statusCode: 302, isRegex: false },
    { from: '/loop', to: '/loop', statusCode: 301 },
    { from: '', to: '/x' },
    { from: '/odd', to: '/x', statusCode: 399 },
    null,
  ]);
  assert.deepEqual(rows, [
    { from: '/old', to: '/new', statusCode: 302, isRegex: false },
    { from: '/odd', to: '/x', statusCode: 301, isRegex: false },
  ]);
  assert.deepEqual(cleanRedirects(null), []);
});

test('redirects: exact and pattern matches; no match and invalid patterns pass through', () => {
  const rows = cleanRedirects([
    { from: '/shop', to: '/collections/all', statusCode: 301 },
    { from: '/product/(.+)', to: '/products/$1', statusCode: 301, isRegex: true },
    { from: '/broken/(', to: '/x', statusCode: 301, isRegex: true },
    { from: `/${'a'.repeat(250)}`, to: '/x', statusCode: 301, isRegex: true },
  ]);
  assert.deepEqual(findRedirect(rows, '/shop'), { to: '/collections/all', statusCode: 301, from: '/shop' });
  assert.equal(findRedirect(rows, '/shop/')?.to, undefined);
  assert.equal(findRedirect(rows, '/product/co-active-gym-vest')?.to, '/products/co-active-gym-vest');
  assert.equal(findRedirect(rows, '/broken/('), null);
  assert.equal(findRedirect(rows, '/elsewhere'), null);
});

test('redirects: a pattern never sends a visitor to another site through their own text', () => {
  const rows = cleanRedirects([
    { from: '/go/(.*)', to: '/$1', statusCode: 301, isRegex: true },
    { from: '/out/(.*)', to: 'https://partner.test/$1', statusCode: 302, isRegex: true },
  ]);
  assert.equal(findRedirect(rows, '/go//evil.test'), null);
  assert.equal(findRedirect(rows, '/go/\\evil.test'), null);
  assert.equal(findRedirect(rows, '/go/collections/sale')?.to, '/collections/sale');
  assert.equal(findRedirect(rows, '/out/page')?.to, 'https://partner.test/page'); // an absolute target is the editor's choice
});
