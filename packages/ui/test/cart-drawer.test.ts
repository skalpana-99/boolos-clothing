// The original cart-drawer tests (SC-component tests/cart-drawer.test.ts), adapted: the drawer shows the ports cart. Her
// checkout-link test is unchanged; her demo-state and Dose-quote tests become tests of preparing the ports cart (the
// quote and credentials are the ports adapters' job).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkoutLink, prepareDrawer } from '../features/cart-drawer/cart-drawer.service.ts';
import type { CartDrawerSource } from '../features/cart-drawer/cart-drawer.types.ts';

const format = (minor: number) => `Rs ${(minor / 100).toLocaleString('en-LK')}`;
const line = (lineId: string, qty: number, unitMinor: number) => ({ lineId, title: `Product ${lineId}`, qty, unitMinor, image: null });
const cart = (changes: Partial<CartDrawerSource> = {}): CartDrawerSource => ({
  lines: [line('a', 2, 399000), line('b', 1, 199000)], itemCount: 3, subtotalMinor: 997000, ...changes,
});

test('items, count and the subtotal come from the server cart, not added up from prices here', () => {
  const view = prepareDrawer(cart({ subtotalMinor: 123400 }), format, '/checkout');
  assert.equal(view.items.length, 2);
  assert.equal(view.itemCount, 3);
  assert.deepEqual(view.totals, { subtotal: 'Rs 1,234' }, 'the supplied subtotal is shown even if prices disagree');
  assert.equal(view.checkoutHref, '/checkout');
});

test('an empty basket has no totals and no checkout link', () => {
  const view = prepareDrawer(cart({ lines: [], itemCount: 0, subtotalMinor: 0 }), format, '/checkout');
  assert.deepEqual(view, { items: [], itemCount: 0, totals: null, checkoutHref: undefined });
});

test('invalid quantities, prices or subtotals fail instead of showing a wrong basket', () => {
  assert.throws(() => prepareDrawer(cart({ lines: [line('a', 0, 100)] }), format), RangeError);
  assert.throws(() => prepareDrawer(cart({ lines: [line('a', 1, -1)] }), format), RangeError);
  for (const subtotalMinor of [-1, 1.5, Number.NaN]) assert.throws(() => prepareDrawer(cart({ subtotalMinor }), format), RangeError);
});

test('checkout destination is supplied and rejects unsafe protocols, credentials and scheme-relative URLs', () => {
  assert.equal(checkoutLink('/checkout?from=drawer'), '/checkout?from=drawer');
  assert.equal(checkoutLink('https://checkout.example.test/start'), 'https://checkout.example.test/start');
  assert.equal(checkoutLink(undefined), undefined);
  for (const href of ['//evil.example', 'javascript:alert(1)', 'http://checkout.example.test', 'https://user:pass@checkout.example.test', '/check out', '/\\evil']) {
    assert.throws(() => checkoutLink(href), TypeError);
  }
});
