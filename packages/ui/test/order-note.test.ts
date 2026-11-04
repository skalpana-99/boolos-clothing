// The original order-note tests (SC-component tests/order-note.test.ts). Normalisation, limits, loading, saving and
// transport tests are hers (no demo/live mode); her Dose commerce-API tests become tests of our routes over a fake
// ports layer, including a ports layer without order notes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseNoteReply, requestSaveNote } from '../features/order-note/order-note.api.ts';
import { getOrderNoteField, normalizeOrderNote, noteCharacterCount, saveOrderNote, validateOrderNote } from '../features/order-note/order-note.service.ts';
import { loadOrderNote, saveNoteRoute } from '../features/order-note/order-note.server.ts';
import type { OrderNotePorts } from '../features/order-note/order-note.types.ts';

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

test('normalisation matches the source contract, retaining line breaks and Sinhala joiners', () => {
  assert.equal(normalizeOrderNote('  Ring\tthe bell.  \r\n\r\n\r\nAfter 5.\u200b  '), 'Ring the bell.\n\nAfter 5.');
  assert.equal(normalizeOrderNote('ශ්‍රී ලංකාව'), 'ශ්‍රී ලංකාව');
  assert.equal(normalizeOrderNote('\n\t  '), null);
  assert.equal(normalizeOrderNote('Line one\u2028Line two'), 'Line one\nLine two');
});

test('limits count Unicode code points without truncation; backend-refused terms and non-text are rejected', () => {
  assert.equal(noteCharacterCount('😀'.repeat(500)), 500);
  assert.equal(validateOrderNote('😀'.repeat(500)).ok, true);
  assert.equal(validateOrderNote('😀'.repeat(501)).ok, false);
  assert.equal(validateOrderNote('Please use COUPON now.').ok, false);
  for (const value of [undefined, {}, 12, true]) assert.equal(validateOrderNote(value).ok, false);
  assert.deepEqual(validateOrderNote('  '), { ok: true, note: null });
});

test('initial data loads once; unavailable, missing carts and shops without notes never look like a loaded blank note', async () => {
  let calls = 0;
  const data = await getOrderNoteField(async () => { calls++; return { ok: true, order_note: 'Existing note' }; });
  assert.equal(calls, 1); assert.equal(data.note, 'Existing note'); assert.equal(data.available, true); assert.equal(data.maxLength, 500);
  const missing = await getOrderNoteField(async () => ({ ok: false, reason: 'cart_missing', uncertain: false }));
  assert.equal(missing.available, false); assert.match(missing.message, /Add an item/);
  const failed = await getOrderNoteField(async () => ({ ok: false, reason: 'unavailable', uncertain: false }));
  assert.equal(failed.available, false); assert.match(failed.message, /couldn’t load/);
  const unsupported = await getOrderNoteField(async () => ({ ok: false, reason: 'note_not_supported', uncertain: false }));
  assert.equal(unsupported.available, false); assert.match(unsupported.message, /aren’t available/);
});

test('service saves canonical text and explicit null for clearing; invalid drafts make no request', async () => {
  let received: string | null | undefined;
  const submit = async (note: string | null) => { received = note; return { ok: true as const, order_note: note }; };
  assert.deepEqual(await saveOrderNote('  Ring the bell  ', 500, undefined, submit), { state: 'saved', note: 'Ring the bell' });
  assert.equal(received, 'Ring the bell');
  assert.deepEqual(await saveOrderNote('  ', 500, undefined, submit), { state: 'saved', note: null });
  assert.equal(received, null);
  let calls = 0;
  const invalid = await saveOrderNote('a'.repeat(501), 500, undefined, async () => { calls++; return { ok: true, order_note: null }; });
  assert.equal(invalid.state, 'error'); assert.equal(calls, 0);
});

test('success must confirm the submitted note; missing persistence and lost responses never claim saved', async () => {
  for (const order_note of [null, 'Another note']) {
    assert.equal((await saveOrderNote('Selected note', 500, undefined, async () => ({ ok: true, order_note }))).state, 'uncertain');
  }
  const failed = await saveOrderNote('Selected note', 500, undefined, async () => ({ ok: false, reason: 'cart_already_ordered', uncertain: false }));
  assert.equal(failed.state, 'error');
  assert.match(failed.message, /already been checked out/);
  const unknown = await saveOrderNote('Selected note', 500, undefined, async () => ({ ok: false, reason: 'toString', uncertain: false }));
  assert.equal(unknown.state, 'error');
});

test('browser transport uses same-origin note-only payloads and performs no automatic retries', async () => {
  let calls = 0;
  const reply = await requestSaveNote('A note', undefined, (async (url, init) => {
    calls++; assert.equal(url, '/api/cart/order-note'); assert.equal(init?.credentials, 'same-origin');
    assert.deepEqual(JSON.parse(String(init?.body)), { order_note: 'A note' });
    return response({ ok: true, order_note: 'A note', contact: { email: 'not-returned' } });
  }) as typeof fetch);
  assert.deepEqual(reply, { ok: true, order_note: 'A note' }); assert.equal(calls, 1);
  calls = 0;
  const lost = await requestSaveNote('A note', undefined, (async () => { calls++; throw new Error('lost'); }) as typeof fetch);
  assert.equal(lost.ok, false); assert.equal(calls, 1);
  if (!lost.ok) assert.equal(lost.uncertain, true);
  assert.equal(parseNoteReply({ ok: true }, 200).ok, false);
});

// ---------- The site's routes over the ports layer ----------
const req = (body: unknown, origin = 'https://shop.example.test') => new Request('https://shop.example.test/api/cart/order-note', {
  method: 'POST', headers: { host: 'shop.example.test', origin }, body: typeof body === 'string' ? body : JSON.stringify(body),
});
const ctx = { sessionId: 's1' };

test('a ports layer without order notes: the page says so and saving is refused, never faked', async () => {
  assert.deepEqual(await loadOrderNote({}, ctx), { ok: false, reason: 'note_not_supported', uncertain: false });
  const r = await saveNoteRoute(req({ order_note: 'Ring the bell' }), {}, ctx);
  assert.equal(r.status, 501);
  assert.deepEqual(r.body, { ok: false, reason: 'note_not_supported', uncertain: false });
});

test('route: saves the normalised note through the ports layer; clearing sends null', async () => {
  const saved: unknown[] = [];
  const ports: OrderNotePorts = { getOrderNote: async () => 'Old', setOrderNote: async (c, n) => { saved.push([c, n]); return n; } };
  assert.deepEqual(await loadOrderNote(ports, ctx), { ok: true, order_note: 'Old' });
  assert.deepEqual((await saveNoteRoute(req({ order_note: '  Ring the bell  ' }), ports, ctx)).body, { ok: true, order_note: 'Ring the bell' });
  assert.deepEqual((await saveNoteRoute(req({ order_note: '' }), ports, ctx)).body, { ok: true, order_note: null });
  assert.deepEqual(saved, [[ctx, 'Ring the bell'], [ctx, null]]);
});

test('route: other origins, non-text, too long and refused terms make no write; basket refusals are definite; the rest uncertain', async () => {
  let writes = 0;
  const ports: OrderNotePorts = { setOrderNote: async (_c, n) => { writes++; return n; } };
  assert.equal((await saveNoteRoute(req({ order_note: 'x' }, 'https://evil.example'), ports, ctx)).status, 403);
  for (const body of ['not json', {}, { order_note: 5 }, { order_note: 'a'.repeat(501) }, { order_note: 'my coupon' }]) {
    assert.equal((await saveNoteRoute(req(body), ports, ctx)).status, 400);
  }
  assert.equal(writes, 0);
  const closed: OrderNotePorts = { setOrderNote: async () => { throw Object.assign(new Error('closed'), { reason: 'cart_closed' }); } };
  assert.deepEqual((await saveNoteRoute(req({ order_note: 'x' }), closed, ctx)).body, { ok: false, reason: 'cart_already_ordered', uncertain: false });
  const empty: OrderNotePorts = { setOrderNote: async () => { throw Object.assign(new Error('empty'), { reason: 'cart_empty' }); } };
  assert.deepEqual((await saveNoteRoute(req({ order_note: 'x' }), empty, ctx)).body, { ok: false, reason: 'cart_missing', uncertain: false });
  const broken: OrderNotePorts = { setOrderNote: async () => { throw new Error('socket hang up'); } };
  assert.deepEqual((await saveNoteRoute(req({ order_note: 'x' }), broken, ctx)).body, { ok: false, reason: 'unconfirmed', uncertain: true });
});
