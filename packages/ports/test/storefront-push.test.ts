import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createPorts } from '../src/index.ts';
import { storefrontKeyService } from '../src/storefront/backend.ts';
import { MemoryFeedStore } from '../src/storefront/feed-store.ts';
import { signQueueMessage, type PushKey } from '../src/storefront/push-hmac.ts';
import { createPushQueue, pushQueueSettings } from '../src/storefront/push-queue.ts';
import { seal, unseal } from '../src/storefront/seal.ts';
import { signV4, sqsClient } from '../src/storefront/sqs.ts';
import { blob, FEED, fakeConnector, make, MERCHANT, mint, signEvent, SITE } from './storefront-fake.ts';

/*
 * The push queue intake (push-queue.ts): sealed, HMAC-signed SQS messages of connector-signed events, applied to the
 * same FeedStore the pull writes. Keys are made here, at test time. SQS is a fake behind fetch: no AWS call is made.
 */

const SEAL_KID = 'dose.platform-seal.t1';
const QUEUE_URL = 'https://sqs.ap-southeast-1.amazonaws.com/000000000000/dose-storefront-events.fifo';
const sealKey = mint();
const pushKey = (id = 'dose-push-1'): PushKey => ({ id, secret_b64u: randomBytes(32).toString('base64url'), created_at: '2026-01-01T00:00:00Z', retired_at: null });
const PUSH = pushKey();

/** The event the connector would push for feed row `seq` (storefront-fake FEED). */
const claims = (seq: number, over: Record<string, unknown> = {}) => {
  const row = FEED.find((r) => r.seq === seq) ?? { seq, kind: 'listing', storefront_uid: null, payload: {} };
  return { iss: 'connector', aud: 'surge-platform', schema: 'storefront-event/1', tenant: MERCHANT, site: SITE, seq, kind: row.kind, storefront_uid: row.storefront_uid ?? null, ref_doctype: null, ref_name: null, channel: null, content: 'full', content_omitted: null, built_at: 1_790_000_000, body: row.payload, ...over };
};

/** One SQS message as the connector sends it: sealed batch body, HMAC over the sealed text. */
function message(events: string[], o: { sealed?: boolean; to?: { kid: string; publicJwk: unknown }; key?: PushKey; schema?: string } = {}) {
  const plain = JSON.stringify({ batch_id: randomBytes(8).toString('hex'), events });
  const to = o.to ?? { kid: SEAL_KID, publicJwk: sealKey.publicJwk };
  const body = o.sealed === false ? plain : seal(plain, to.publicJwk as never, { typ: 'surge/sealed', v: 1, kid: to.kid, tenant: MERCHANT });
  return { body, attributes: signQueueMessage({ key: o.key ?? PUSH, merchant: MERCHANT, schema: o.schema ?? 'storefront-batch/1', body }) };
}

/** A fake SQS JSON endpoint: hands out the queued messages once, records deletes and every call's headers. */
function fakeSqs(queue: { body: string; attributes: Record<string, string> }[]) {
  const calls: { target: string; auth: string; body: any }[] = [];
  const deleted: string[] = [];
  const fetchFn = (async (url: string, init: any) => {
    assert.equal(url, 'https://sqs.ap-southeast-1.amazonaws.com/');
    const body = JSON.parse(init.body);
    calls.push({ target: init.headers['x-amz-target'], auth: init.headers.authorization, body });
    if (init.headers['x-amz-target'] === 'AmazonSQS.ReceiveMessage') {
      const out = queue.splice(0, 10).map((m, i) => ({ MessageId: `m${i}`, ReceiptHandle: `r${i}-${m.body.length}`, Body: m.body, MessageAttributes: Object.fromEntries(Object.entries(m.attributes).map(([k, v]) => [k, { DataType: 'String', StringValue: v }])) }));
      return new Response(JSON.stringify({ Messages: out }), { status: 200 });
    }
    deleted.push(body.ReceiptHandle);
    return new Response('{}', { status: 200 });
  }) as unknown as typeof fetch;
  return { calls, deleted, fetchFn };
}

function harness(queue: ReturnType<typeof message>[], o: { sealKeys?: Record<string, unknown>; requireSealed?: boolean; hmacKeys?: PushKey[]; store?: MemoryFeedStore; lockWaitMs?: number } = {}) {
  const store = o.store ?? new MemoryFeedStore();
  const erp = fakeConnector();
  const backend = make(erp.fetchFn, blob(), { feedStore: store });
  const sqs = fakeSqs(queue);
  const logs: Record<string, unknown>[] = [];
  const q = createPushQueue({
    client: sqsClient({ queueUrl: QUEUE_URL, region: 'ap-southeast-1', credentials: { accessKeyId: 'test-id', secretAccessKey: randomBytes(20).toString('base64') }, fetch: sqs.fetchFn }),
    store,
    apply: (events, signal) => backend.applyPushed(events, signal),
    keys: storefrontKeyService(blob(), MERCHANT),
    merchant: MERCHANT,
    site: SITE,
    hmacKeys: o.hmacKeys ?? [PUSH],
    sealKeys: (o.sealKeys ?? { [SEAL_KID]: sealKey.privateJwk }) as never,
    requireSealed: o.requireSealed ?? true,
    log: (l) => logs.push(l),
    ...(o.lockWaitMs !== undefined ? { lockWaitMs: o.lockWaitMs } : {}),
  });
  const feedCalls = () => erp.calls.filter((c) => c.method === 'feed_changes').map((c) => c.body.since_seq);
  return { store, q, sqs, logs, feedCalls };
}

test('a sealed, signed batch is applied to the feed store and deleted after the commit', async () => {
  const h = harness([message([1, 2, 3].map((s) => signEvent(claims(s))))]);
  const r = await h.q.pollOnce();
  assert.deepEqual(r.outcomes, ['applied']);
  assert.equal(await h.store.cursor(), 3);
  assert.ok((await h.store.snapshot()).items.listing.has(FEED[0].storefront_uid!));
  assert.deepEqual(h.sqs.deleted.length, 1);
  assert.deepEqual(h.feedCalls(), [], 'no pull was needed');
  assert.match(h.sqs.calls[0].auth, /^AWS4-HMAC-SHA256 Credential=test-id\/\d{8}\/ap-southeast-1\/sqs\/aws4_request, SignedHeaders=content-type;host;x-amz-date;x-amz-target, Signature=[0-9a-f]{64}$/);
});

test('a bad HMAC is refused before anything is opened, and the message is left', async () => {
  let touched = false;
  const spy = new Proxy({}, { get: () => { touched = true; return undefined; } });
  const good = message([signEvent(claims(1))]);
  const badSig = { ...good, attributes: { ...good.attributes, 'X-Surge-Signature': `v1=${'0'.repeat(64)}` } };
  const swapped = { body: message([signEvent(claims(1))]).body, attributes: good.attributes }; // another body under this HMAC
  const h = harness([badSig, swapped, message([signEvent(claims(1))], { key: pushKey('dose-push-unknown') })], { sealKeys: spy });
  const r = await h.q.pollOnce();
  assert.deepEqual(r.outcomes, ['refused:bad_hmac', 'refused:bad_hmac', 'refused:unknown_key']);
  assert.equal(touched, false, 'the seal keys were never looked at');
  assert.equal(h.sqs.deleted.length, 0);
  assert.equal(await h.store.cursor(), 0);
  assert.ok(h.logs.every((l) => !JSON.stringify(l).includes(good.body.slice(0, 40))), 'no body in the log');
});

test('an unsealed body is refused while sealing is required, and taken when it is not', async () => {
  const plain = () => message([signEvent(claims(1))], { sealed: false });
  assert.deepEqual((await harness([plain()]).q.pollOnce()).outcomes, ['refused:unsealed']);
  assert.deepEqual((await harness([plain()], { requireSealed: false }).q.pollOnce()).outcomes, ['applied']);
});

test('an unknown seal kid, or the right kid with the wrong key, is refused', async () => {
  const other = mint();
  const h = harness([
    message([signEvent(claims(1))], { to: { kid: 'dose.platform-seal.nobody', publicJwk: sealKey.publicJwk } }),
    message([signEvent(claims(1))], { to: { kid: SEAL_KID, publicJwk: other.publicJwk } }),
  ]);
  assert.deepEqual((await h.q.pollOnce()).outcomes, ['refused:unknown_seal_kid', 'refused:bad_seal:did_not_open']);
  assert.equal(h.sqs.deleted.length, 0);
});

test('each event is checked: a forged signature or another tenant refuses the whole message', async () => {
  const h = harness([
    message([signEvent(claims(1)), signEvent(claims(2), mint().privateJwk)]),
    message([signEvent(claims(1, { tenant: 'someone-else' }))]),
  ]);
  assert.deepEqual((await h.q.pollOnce()).outcomes, ['refused:bad_event:bad_signature', 'refused:bad_event:wrong_tenant']);
  assert.equal(await h.store.cursor(), 0, 'nothing of a refused message is applied');
});

test('keys in _G<n> slots still work: an old seal key and an old push key', async () => {
  const oldSeal = mint();
  const oldPush = pushKey('dose-push-old');
  const env = {
    PUSH_QUEUE_URL: QUEUE_URL, PUSH_QUEUE_REGION: 'ap-southeast-1', PUSH_QUEUE_ACCESS_KEY_ID: 'test-id', PUSH_QUEUE_SECRET_ACCESS_KEY: 'test-secret',
    ERP_SEAL_KEYS: JSON.stringify({ [SEAL_KID]: { merchant: MERCHANT, scope: 'platform-seal', alg: 'ECDH-ES', publicJwk: sealKey.publicJwk, privateJwk: sealKey.privateJwk } }),
    ERP_SEAL_KEYS_G1: JSON.stringify({ 'dose.platform-seal.old': { merchant: MERCHANT, scope: 'platform-seal', alg: 'ECDH-ES', publicJwk: oldSeal.publicJwk, privateJwk: oldSeal.privateJwk } }),
    PUSH_HMAC_KEYS: JSON.stringify({ merchant: MERCHANT, keys: [PUSH] }),
    PUSH_HMAC_KEYS_G1: JSON.stringify({ merchant: MERCHANT, keys: [oldPush] }),
  };
  const s = pushQueueSettings(env, MERCHANT);
  assert.deepEqual(Object.keys(s.sealKeys).sort(), [SEAL_KID, 'dose.platform-seal.old'].sort());
  assert.equal(s.requireSealed, true, 'sealing is required unless PUSH_QUEUE_REQUIRE_SEALED=0');
  const h = harness([message([signEvent(claims(1))], { to: { kid: 'dose.platform-seal.old', publicJwk: oldSeal.publicJwk }, key: oldPush })], { sealKeys: s.sealKeys, hmacKeys: s.hmacKeys });
  assert.deepEqual((await h.q.pollOnce()).outcomes, ['applied']);

  // A broken variable is named, never quoted.
  const secret = randomBytes(12).toString('hex');
  assert.throws(() => pushQueueSettings({ ...env, ERP_SEAL_KEYS_G2: `{"d":"${secret}` }, MERCHANT), (e: Error) => e.message.includes('ERP_SEAL_KEYS_G2') && !e.message.includes(secret));
  assert.throws(() => pushQueueSettings({ ...env, PUSH_QUEUE_URL: '' }, MERCHANT), /PUSH_QUEUE_URL/);
});

test("Dose's sealed vectors (made by the connector's sealing.py) open to their plaintext", () => {
  const v = JSON.parse(readFileSync(new URL('./fixtures/dose-sealed-vectors.json', import.meta.url), 'utf8'));
  assert.ok(v.cases.length >= 3);
  for (const c of v.cases) assert.equal(unseal(c.token, v.recipient.privateJwk).toString('utf8'), c.plaintext, c.name);
});

test('a duplicate seq is a no-op, and the message is still deleted', async () => {
  const store = new MemoryFeedStore();
  await harness([message([1, 2, 3].map((s) => signEvent(claims(s))))], { store }).q.pollOnce();
  const h = harness([message([2, 3].map((s) => signEvent(claims(s))))], { store });
  assert.deepEqual((await h.q.pollOnce()).outcomes, ['duplicate']);
  assert.equal(h.sqs.deleted.length, 1);
  assert.equal(await store.cursor(), 3);
  assert.deepEqual(h.feedCalls(), []);
});

test('a gap runs the normal pull first, which fills it from the feed', async () => {
  const h = harness([message([5, 6].map((s) => signEvent(claims(s))))]);
  assert.deepEqual((await h.q.pollOnce()).outcomes, ['applied']);
  assert.deepEqual(h.feedCalls(), [0], 'the pull read the feed from the cursor');
  assert.equal(await h.store.cursor(), FEED[FEED.length - 1].seq);
});

test('a change only the sweeps carry (a price) runs the pull instead of being applied on its own', async () => {
  const h = harness([message([signEvent(claims(1, { kind: 'price', body: { prices: [] } }))])]);
  assert.deepEqual((await h.q.pollOnce()).outcomes, ['applied']);
  assert.deepEqual(h.feedCalls(), [0]);
});

test('push and pull never run together: while the pull holds the lock, the message is left', async () => {
  const store = new MemoryFeedStore();
  let release!: () => void;
  const held = store.tryLock(() => new Promise<void>((r) => { release = r; }));
  const h = harness([message([signEvent(claims(1))])], { store, lockWaitMs: 50 });
  assert.deepEqual((await h.q.pollOnce()).outcomes, ['busy']);
  assert.equal(h.sqs.deleted.length, 0);
  release();
  await held;
});

test('switch off: no push queue and not one queue call; on without the feed sync is refused', () => {
  let calls = 0;
  const spy = (async () => { calls++; return new Response('{}'); }) as unknown as typeof fetch;
  const env = { PUSH_QUEUE_URL: QUEUE_URL, PUSH_QUEUE_REGION: 'ap-southeast-1', PUSH_QUEUE_ACCESS_KEY_ID: 'a', PUSH_QUEUE_SECRET_ACCESS_KEY: 'b', PUSH_HMAC_KEYS: JSON.stringify({ merchant: MERCHANT, keys: [PUSH] }), ERP_SEAL_KEYS: JSON.stringify({ [SEAL_KID]: { merchant: MERCHANT, scope: 'platform-seal', privateJwk: sealKey.privateJwk, publicJwk: sealKey.publicJwk } }) };
  const base = {
    adapter: 'storefront' as const, environment: 'test' as const, shopName: 'T', siteOrigin: 'http://127.0.0.1:4321', currency: 'LKR', country: 'LKA', orderPrefix: 'TST', signIn: 'none' as const, fulfilmentKinds: ['delivery' as const], secret: 'x'.repeat(40),
    storefront: { baseUrl: 'http://127.0.0.1:8090', site: SITE, merchant: MERCHANT, channel: 'dose-web', apiKey: 'k', apiSecret: 's', keys: blob() },
    feedSync: { enabled: true, intervalSeconds: 60 },
  };
  assert.equal(createPorts(base).pushQueue, undefined);
  assert.equal(createPorts({ ...base, push: { enabled: false, env, fetch: spy } }).pushQueue, undefined);
  assert.equal(calls, 0);
  assert.ok(createPorts({ ...base, push: { enabled: true, env, fetch: spy } }).pushQueue, 'on: built (it calls SQS only once started)');
  assert.equal(calls, 0);
  assert.throws(() => createPorts({ ...base, feedSync: { enabled: false, intervalSeconds: 60 }, push: { enabled: true, env, fetch: spy } }), /needs erp.feedSync/);
});

test("SigV4 matches AWS's published example (aws-sig-v4-test-suite get-vanilla)", () => {
  // AWS's documented example credentials and expected signature; not a real key.
  const h = signV4({ method: 'GET', url: 'https://example.amazonaws.com/', region: 'us-east-1', service: 'service', credentials: { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY' }, now: new Date('2015-08-30T12:36:00Z') });
  assert.equal(h.authorization, 'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31');
});
