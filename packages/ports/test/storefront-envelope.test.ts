// The storefront_connector envelope (src/storefront/envelope.ts): Dose's envelope tests (platform/packages/envelope/test/
// envelope.test.mjs, 68f518ab) run against our copy, with the connector's own vectors (connector-repo
// storefront_connector/tests/fixtures/envelope-vectors.json, copied to fixtures/storefront-envelope-vectors.json).
// Envelope unit tests, plus the cross-language vector assertions.
//
// A vector asserts two separable things (see vectors/generate.mjs):
//   1. the signing input, byte for byte  - where canonicalisation bugs live;
//   2. that a pre-computed signature verifies - where DER <-> raw r||s bugs live.
// It must NOT assert that a fresh signature equals the recorded one: ECDSA is
// non-deterministic, and a test that asserted that would be wrong, not strict.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const {
  sign,
  verify,
  signRequest,
  signResponse,
  signingInput,
  MemoryNonceStore,
  EnvelopeError,
  assertUnderCap,
  measure,
  BODY_CAP_BYTES,
  PREVIOUS_KEY_GRACE_SECONDS,
} = await import('../src/storefront/envelope.ts');

const vectors = JSON.parse(readFileSync(join(here, 'fixtures', 'storefront-envelope-vectors.json'), 'utf8'));

function keyService(entries) {
  return {
    async signingKey(merchant, scope) {
      const k = entries.find((e) => e.merchant === merchant && e.scope === scope && !e.retiredAt);
      if (!k) throw new Error(`no signing key ${merchant}/${scope}`);
      return { kid: k.kid, merchant, scope, privateJwk: k.privateJwk };
    },
    async verifyingKeys(kid) {
      return entries.filter((e) => e.kid === kid).map((e) => ({ kid: e.kid, merchant: e.merchant, scope: e.scope, publicJwk: e.publicJwk, ...(e.retiredAt ? { retiredAt: e.retiredAt } : {}) }));
    },
  };
}

function mintKey(kid, merchant, scope, retiredAt) {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return { kid, merchant, scope, privateJwk: privateKey.export({ format: 'jwk' }), publicJwk: publicKey.export({ format: 'jwk' }), retiredAt };
}

const DOSE = mintKey('dose.platform.k1', 'dose', 'platform');
const DOSE_CONN = mintKey('dose.connector.k1', 'dose', 'connector');
const CLIENTB = mintKey('clientb.platform.k1', 'clientb', 'platform');
const KEYS = keyService([DOSE, DOSE_CONN, CLIENTB]);

const baseVerify = (over = {}) => ({
  expectedAudience: 'connector',
  expectedSite: 'dose.localhost',
  expectedMerchant: 'dose',
  keys: KEYS,
  nonces: new MemoryNonceStore(),
  ...over,
});

test('vectors: signing input is byte-identical', () => {
  for (const c of vectors.cases) {
    const expected = signingInput(c.header_b64, c.payload_b64).toString('ascii');
    assert.equal(expected, c.signing_input, `${c.name}: signing input drifted`);
    // And the header/payload really do decode back to the documented objects.
    assert.deepEqual(JSON.parse(Buffer.from(c.header_b64, 'base64url').toString('utf8')), c.header);
    assert.deepEqual(JSON.parse(Buffer.from(c.payload_b64, 'base64url').toString('utf8')), c.payload);
  }
});

test('vectors: the recorded signature verifies', async () => {
  const { createPublicKey } = await import('node:crypto');
  const pub = createPublicKey({ key: vectors.key.publicJwk, format: 'jwk' });
  for (const c of vectors.cases) {
    const v = createVerify('SHA256');
    v.update(Buffer.from(c.signing_input, 'ascii'));
    v.end();
    assert.ok(v.verify({ key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(c.signature_b64, 'base64url')), `${c.name}: recorded signature did not verify`);
  }
});

test('a signed request round-trips', async () => {
  const { envelope, payload } = await signRequest(
    { site: 'dose.localhost', merchant: 'dose', method: 'storefront_connector.api.quote_cart', body: { cart_id: 'c1' } },
    await KEYS.signingKey('dose', 'platform'),
  );
  const out = await verify(envelope, baseVerify({ expectedMethod: 'storefront_connector.api.quote_cart' }));
  assert.equal(out.payload.nonce, payload.nonce);
  assert.deepEqual(out.payload.body, { cart_id: 'c1' });
});

test('a signed response carries site, site_epoch, build, nonce and expiry', async () => {
  const { envelope } = await signResponse(
    { site: 'dose.localhost', merchant: 'dose', siteEpoch: 'e1', connectorBuild: '0.1.0+test', ok: true, body: { grand_total_minor: 440000 } },
    await KEYS.signingKey('dose', 'connector'),
  );
  const out = await verify(envelope, baseVerify({ expectedAudience: 'surge-platform' }));
  assert.equal(out.payload.site_epoch, 'e1');
  assert.equal(out.payload.connector_build, '0.1.0+test');
  assert.ok(out.payload.exp > out.payload.iat);
});

test("client B's key is refused by Dose's site", async () => {
  const { envelope } = await signRequest(
    { site: 'dose.localhost', merchant: 'dose', method: 'm', body: {} },
    await KEYS.signingKey('clientb', 'platform'),
  );
  await assert.rejects(() => verify(envelope, baseVerify()), (e) => e instanceof EnvelopeError && e.reason === 'wrong_merchant');
});

test('a tampered payload is rejected', async () => {
  const { envelope } = await signRequest({ site: 'dose.localhost', merchant: 'dose', method: 'm', body: { amount: 1 } }, await KEYS.signingKey('dose', 'platform'));
  const [h, p, s] = envelope.split('.');
  const tampered = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), body: { amount: 999999 } })).toString('base64url');
  await assert.rejects(() => verify(`${h}.${tampered}.${s}`, baseVerify()), (e) => e.reason === 'bad_signature');
});

test('an unsigned envelope is rejected', async () => {
  await assert.rejects(() => verify('not.an.envelope', baseVerify()), (e) => e instanceof EnvelopeError);
  await assert.rejects(() => verify('onepart', baseVerify()), (e) => e.reason === 'malformed');
});

test('a replayed nonce is rejected', async () => {
  const nonces = new MemoryNonceStore();
  const { envelope } = await signRequest({ site: 'dose.localhost', merchant: 'dose', method: 'm', body: {} }, await KEYS.signingKey('dose', 'platform'));
  await verify(envelope, baseVerify({ nonces }));
  await assert.rejects(() => verify(envelope, baseVerify({ nonces })), (e) => e.reason === 'replayed_nonce');
});

test('an expired envelope is rejected, and the wrong site, audience and method too', async () => {
  const key = await KEYS.signingKey('dose', 'platform');
  const old = await signRequest({ site: 'dose.localhost', merchant: 'dose', method: 'm', body: {}, now: Date.now() - 600_000 }, key);
  await assert.rejects(() => verify(old.envelope, baseVerify()), (e) => e.reason === 'expired');

  const wrongSite = await signRequest({ site: 'client-b.localhost', merchant: 'dose', method: 'm', body: {} }, key);
  await assert.rejects(() => verify(wrongSite.envelope, baseVerify()), (e) => e.reason === 'wrong_site');

  const ok = await signRequest({ site: 'dose.localhost', merchant: 'dose', method: 'm', body: {} }, key);
  await assert.rejects(() => verify(ok.envelope, baseVerify({ expectedAudience: 'surge-platform' })), (e) => e.reason === 'wrong_audience');

  const ok2 = await signRequest({ site: 'dose.localhost', merchant: 'dose', method: 'quote_cart', body: {} }, key);
  await assert.rejects(() => verify(ok2.envelope, baseVerify({ expectedMethod: 'place_order' })), (e) => e.reason === 'wrong_method');
});

test('the previous platform key still verifies inside the 25-hour grace window', async () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const fresh = mintKey('dose.platform.k2', 'dose', 'platform');
  const retiredInside = mintKey('dose.platform.k0', 'dose', 'platform', nowSec - (PREVIOUS_KEY_GRACE_SECONDS - 3600));
  const retiredOutside = mintKey('dose.platform.k-1', 'dose', 'platform', nowSec - (PREVIOUS_KEY_GRACE_SECONDS + 3600));
  const keys = keyService([fresh, retiredInside, retiredOutside]);

  const inside = await signRequest({ site: 'dose.localhost', merchant: 'dose', method: 'm', body: {} }, { kid: retiredInside.kid, merchant: 'dose', scope: 'platform', privateJwk: retiredInside.privateJwk });
  const out = await verify(inside.envelope, baseVerify({ keys, nonces: new MemoryNonceStore() }));
  assert.equal(out.kid, 'dose.platform.k0');

  const outside = await signRequest({ site: 'dose.localhost', merchant: 'dose', method: 'm', body: {} }, { kid: retiredOutside.kid, merchant: 'dose', scope: 'platform', privateJwk: retiredOutside.privateJwk });
  await assert.rejects(() => verify(outside.envelope, baseVerify({ keys, nonces: new MemoryNonceStore() })), (e) => e.reason === 'bad_signature');
});

test('the 64 KB cap is measured on the encoded envelope and refuses before sending', async () => {
  const key = await KEYS.signingKey('dose', 'platform');
  const big = 'x'.repeat(BODY_CAP_BYTES);
  await assert.rejects(
    () => signRequest({ site: 'dose.localhost', merchant: 'dose', method: 'm', body: { blob: big } }, key),
    (e) => e.reason === 'over_cap',
  );
  const small = await signRequest({ site: 'dose.localhost', merchant: 'dose', method: 'm', body: {} }, key);
  const m = measure(small.envelope);
  assert.ok(m.underCap && m.bytes < 1024, `an empty request should be tiny, got ${m.bytes}`);
  assert.equal(m.cap, 65536);
  assert.doesNotThrow(() => assertUnderCap(small.envelope));
});
