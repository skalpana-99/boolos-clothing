import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientIp } from '../src/index.ts';

test('behind one trusted proxy: the last X-Forwarded-For entry, never one the client wrote', () => {
  assert.equal(clientIp({ forwardedFor: '203.0.113.7', trustedHops: 1 }), '203.0.113.7');
  // A client that sends its own header: the proxy appends the real address, which is the one used.
  assert.equal(clientIp({ forwardedFor: '1.2.3.4, 203.0.113.7', trustedHops: 1 }), '203.0.113.7');
  assert.equal(clientIp({ forwardedFor: ' 1.2.3.4 ,  2001:db8::1 ', trustedHops: 1 }), '2001:db8::1');
});

test('two trusted proxies: the second entry from the right', () => {
  assert.equal(clientIp({ forwardedFor: 'spoofed, 198.51.100.9, 10.0.0.2', trustedHops: 2 }), '198.51.100.9');
});

test('fewer entries than trusted hops, or junk: no IP (never the proxy address)', () => {
  assert.equal(clientIp({ forwardedFor: '', trustedHops: 1, clientAddress: () => '10.0.0.1' }), undefined);
  assert.equal(clientIp({ forwardedFor: null, trustedHops: 1 }), undefined);
  assert.equal(clientIp({ forwardedFor: '203.0.113.7', trustedHops: 2 }), undefined);
  assert.equal(clientIp({ forwardedFor: 'not an ip', trustedHops: 1 }), undefined);
});

test('no trusted proxy: the header is ignored and the connection address is used', () => {
  assert.equal(clientIp({ forwardedFor: '1.2.3.4', trustedHops: 0, clientAddress: () => '127.0.0.1' }), '127.0.0.1');
  assert.equal(clientIp({ trustedHops: 0, clientAddress: () => { throw new Error('unknown'); } }), undefined);
  assert.equal(clientIp({ trustedHops: 0 }), undefined);
});
