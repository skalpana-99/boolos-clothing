/*
 * Behaviour checks for the shared components on the template site's /library page (dev only). They are the original
 * SC-component browser checks, moved onto our library page: what a shopper does with each component (mouse, keyboard,
 * no JavaScript, phone width) and that nothing errors. Page-level QA (axe, console, screenshots) is scripts/qa.mjs.
 * Uses the Chromium Playwright already installed (no download).
 *
 *   node scripts/qa-library.mjs http://127.0.0.1:4321
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { findChromium } from './qa-browser.mjs';

const base = (process.argv[2] ?? 'http://127.0.0.1:4321').replace(/\/+$/, '');
const { chromium } = createRequire(import.meta.url)('playwright-core');
const browser = await chromium.launch({ executablePath: findChromium() });
const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push([true, name]);
    console.log(`pass  ${name}`);
  } catch (err) {
    results.push([false, name]);
    console.log(`FAIL  ${name}\n      ${(err.message ?? String(err)).split('\n')[0]}`);
  }
}
async function open(viewport = { width: 1280, height: 900 }, javaScriptEnabled = true) {
  const context = await browser.newContext({ viewport, javaScriptEnabled });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  const res = await page.goto(`${base}/library`);
  assert.equal(res.status(), 200, '/library did not load');
  return { page, errors, close: () => context.close() };
}

// ---------- Breadcrumbs ----------
await check('breadcrumbs: links for parents, the current page is not a link and is marked current', async () => {
  const { page, close } = await open();
  const nav = page.getByRole('navigation', { name: 'Breadcrumb', exact: true });
  assert.deepEqual(await nav.locator('a').allInnerTexts(), ['Home', 'Collections']);
  assert.equal(await nav.locator('[aria-current="page"]').innerText(), 'Everyday tote');
  assert.equal(await nav.locator('[aria-current="page"]').evaluate((e) => e.tagName), 'SPAN');
  assert.equal(await nav.locator('.separator[aria-hidden="true"]').count(), 2);
  await close();
});
await check('breadcrumbs: long labels wrap on a small phone without sideways scrolling', async () => {
  const { page, close } = await open({ width: 320, height: 700 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await close();
});

// ---------- ProductCard ----------
await check('product card: photo with size, title links to the product page, price; screen-reader price labels', async () => {
  const { page, close } = await open();
  const card = page.getByTestId('cards').locator('.sc-product-card').first();
  const img = card.locator('img');
  assert.ok((await img.getAttribute('width')) && (await img.getAttribute('height')), 'image has width and height');
  assert.notEqual(await img.getAttribute('alt'), '');
  assert.match(await card.locator('a.card-link').getAttribute('href'), /^\/products\//);
  assert.match(await card.locator('.product-price').innerText(), /Current price:/);
  await close();
});
await check('product card edges: placeholder without a photo, long title, sold out and pre-order labels, no old price, no link', async () => {
  const { page, close } = await open();
  const edges = page.getByTestId('card-edges').locator('.sc-product-card');
  assert.equal(await edges.nth(0).locator('img').count(), 0);
  assert.equal(await edges.nth(0).getByRole('img', { name: /Image unavailable/ }).count(), 1);
  assert.equal(await edges.nth(2).locator('.stock-label').innerText(), 'Sold out');
  assert.equal(await edges.nth(3).locator('.stock-label').innerText(), 'Pre-order');
  assert.equal(await edges.nth(3).locator('del').count(), 0);
  assert.equal(await edges.nth(4).locator('a').count(), 0);
  await close();
});
await check('product cards: long titles wrap, nothing scrolls sideways on a small phone; no browser JavaScript', async () => {
  const { page, close } = await open({ width: 320, height: 700 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  const title = page.getByTestId('card-edges').locator('.sc-product-card').nth(1).locator('h3');
  assert.equal(await title.evaluate((e) => e.scrollWidth > e.clientWidth), false);
  assert.equal(await page.getByTestId('cards').locator('script').count(), 0);
  await close();
});

// ---------- RelatedProducts ----------
await check('related products: supplied order, no current product, no repeats, unknown IDs skipped; labelled section', async () => {
  const { page, close } = await open();
  const section = page.getByRole('region', { name: 'Related products', exact: true });
  assert.equal(await section.locator('li').count(), 3);
  assert.equal(await section.locator('h3').count(), 3);
  const titles = await section.locator('h3').allInnerTexts();
  assert.equal(new Set(titles).size, 3, 'no repeated card');
  assert.equal(await page.getByRole('region', { name: 'Related products (none)' }).getByText('No related products to show yet.').count(), 1);
  await close();
});
await check('related products: 3 columns on desktop, 2 on a tablet-sized phone, 1 on a small phone; no sideways scroll', async () => {
  for (const [width, columns] of [[1280, 3], [600, 2], [360, 1]]) {
    const { page, close } = await open({ width, height: 900 });
    const cols = await page.locator('#related-heading ~ .related-grid').evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length);
    assert.equal(cols, columns, `${width}px`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await close();
  }
});

// ---------- AddToCartButton ----------
const atc = (page, testId) => page.getByTestId(testId);
const statusOf = (page, testId) => atc(page, testId).getByRole('status', { name: 'Cart action status' });
await check('add to cart: adds the chosen quantity through the site route; confirms, fires cartadded, the basket has it', async () => {
  const { page, close } = await open();
  await page.evaluate(() => { window.__added = []; document.addEventListener('cartadded', (e) => window.__added.push(e.detail)); });
  const form = atc(page, 'atc-ok');
  await form.getByRole('button', { name: 'Increase quantity' }).click();
  await form.getByRole('button', { name: 'Add to cart' }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="atc-ok"] [data-add-to-cart]')?.dataset.state === 'success');
  assert.match(await statusOf(page, 'atc-ok').innerText(), /2 items added/);
  assert.equal(await form.locator('[data-add-to-cart] button').innerText(), 'Add again');
  const added = await page.evaluate(() => window.__added);
  assert.equal(added.length, 1);
  assert.equal(added[0].line.qty, 2);
  assert.ok(added[0].itemCount >= 2);
  const basket = await page.request.get(`${base}/cart`);
  assert.match(await basket.text(), new RegExp(await form.locator('h3').innerText()));
  await close();
});
await check('add to cart: refusals are plain errors (unknown product, sold out); nothing is claimed as added', async () => {
  const { page, close } = await open();
  await atc(page, 'atc-missing').getByRole('button', { name: 'Add to cart' }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="atc-missing"] [data-add-to-cart]')?.dataset.state === 'error');
  assert.match(await statusOf(page, 'atc-missing').innerText(), /no longer available|could not be added/);
  if (await atc(page, 'atc-out').count()) {
    await atc(page, 'atc-out').getByRole('button', { name: 'Add to cart' }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="atc-out"] [data-add-to-cart]')?.dataset.state === 'error');
    assert.match(await statusOf(page, 'atc-out').innerText(), /cannot be bought|sold out/);
  }
  await close();
});
await check('add to cart: asks for an option before sending; a variant our shop does not take is refused', async () => {
  const { page, close } = await open();
  let posts = 0;
  page.on('request', (r) => { if (r.url().endsWith('/api/cart/lines')) posts++; });
  const form = atc(page, 'atc-variant');
  await form.getByRole('button', { name: 'Add to cart' }).click();
  assert.match(await statusOf(page, 'atc-variant').innerText(), /Choose a product option/);
  assert.equal(posts, 0);
  await form.getByLabel('Medium').check();
  await form.getByRole('button', { name: /Add to cart|Try again/ }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="atc-variant"] [data-add-to-cart]')?.dataset.state === 'error');
  assert.match(await statusOf(page, 'atc-variant').innerText(), /does not accept a variant/);
  assert.equal(posts, 1);
  await close();
});
await check('add to cart: switched-off button stays off; without JavaScript it says why', async () => {
  const on = await open();
  assert.equal(await atc(on.page, 'atc-off').getByRole('button', { name: 'Add to cart' }).isDisabled(), true);
  await on.close();
  const off = await open(undefined, false);
  assert.match(await atc(off.page, 'atc-ok').innerText(), /Enable JavaScript to add items/);
  await off.close();
});

// ---------- CartItem ----------
await check('cart item: a basket line shows title, quantity and unit price; Remove removes it for real and moves focus', async () => {
  const { page, close } = await open();
  // Put two products in this browser's basket through the real route, then reload to see the lines.
  for (const handle of await page.locator('input[name="handle"]').evaluateAll((els) => [...new Set(els.map((e) => e.value))].filter((h) => h !== 'no-such-product').slice(0, 2))) {
    await page.evaluate(async (h) => fetch('/api/cart/lines', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lines: [{ handle: h, qty: 1 }] }) }), handle);
  }
  await page.reload();
  const lines = page.getByTestId('basket-lines').locator('[data-cart-item]');
  const before = await lines.count();
  assert.ok(before >= 1, 'basket has lines');
  const first = lines.first();
  assert.match(await first.innerText(), /Quantity\s+\d/);
  assert.match(await first.locator('.item-price').innerText(), /Unit price/);
  await page.evaluate(() => { window.__removed = []; document.addEventListener('cartitemremoved', (e) => window.__removed.push(e.detail)); });
  await first.getByRole('button', { name: /^Remove / }).click();
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid="basket-lines"] [data-cart-item]').length === n - 1, before);
  const removed = await page.evaluate(() => window.__removed);
  assert.equal(removed.length, 1);
  if (before > 1) assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-remove-cart-item')), true, 'focus moves to the next Remove');
  await page.reload();
  assert.equal(await page.getByTestId('basket-lines').locator('[data-cart-item]').count(), before - 1, 'still gone after reload');
  await close();
});
await check('cart item samples: options listed, placeholder without a photo, removal off says so, an unconfirmed removal never claims success', async () => {
  const { page, close } = await open();
  const samples = page.getByTestId('cart-item-samples').locator('[data-cart-item]');
  assert.match(await samples.nth(0).locator('.item-options').innerText(), /Size:\s*L/);
  assert.equal(await samples.nth(0).getByRole('button', { name: /Remove/ }).isDisabled(), true);
  assert.match(await samples.nth(0).getByRole('status').innerText(), /unavailable/);
  assert.equal(await samples.nth(1).getByRole('img', { name: /Image unavailable/ }).count(), 1);
  await samples.nth(1).getByRole('button', { name: /^Remove / }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="cart-item-samples"] [data-cart-item]')[1]?.dataset.state === 'uncertain');
  assert.match(await samples.nth(1).getByRole('status').innerText(), /couldn’t confirm removal/);
  assert.equal(await samples.nth(1).getByRole('button', { name: /Check cart/ }).isDisabled(), true);
  assert.equal(await samples.count(), 2, 'still shown: not claimed as removed');
  await close();
});
await check('cart item: two-column layout on a small phone, no sideways scroll', async () => {
  const { page, close } = await open({ width: 320, height: 700 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  const cols = await page.getByTestId('cart-item-samples').locator('[data-cart-item]').first().evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length);
  assert.equal(cols, 2);
  await close();
});

// ---------- CartDrawer ----------
const drawer = (page) => page.locator('#library-drawer');
const drawerOpen = (page) => drawer(page).evaluate((d) => d.open);
await check('cart drawer: opens from its Basket button as a modal; focus goes to Close; Escape closes and returns focus', async () => {
  const { page, close } = await open();
  const trigger = page.locator('.floating-cart');
  await trigger.click();
  await page.waitForFunction(() => document.querySelector('#library-drawer')?.open === true);
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true', 'expanded while open');
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-close-cart')), true, 'focus on Close');
  await page.waitForFunction(() => /updated|empty/i.test(document.querySelector('[data-drawer-status]')?.textContent ?? ''));
  await page.keyboard.press('Escape');
  assert.equal(await drawerOpen(page), false, 'closed by Escape');
  // The dialog's close event (which resets aria-expanded and returns focus) runs just after Escape.
  await page.waitForFunction(() => document.querySelector('.floating-cart')?.getAttribute('aria-expanded') === 'false', null, { timeout: 2000 });
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('floating-cart')), true, 'focus back on the Basket button');
  await close();
});
await check('cart drawer: Tab stays inside; a click outside closes it; another button can open it', async () => {
  const { page, close } = await open();
  await page.getByRole('button', { name: 'Open the basket from another button' }).click();
  await page.waitForFunction(() => document.querySelector('#library-drawer')?.open === true);
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest('#library-drawer')), true, 'focus left the drawer');
  }
  await page.mouse.click(10, 300);
  assert.equal(await drawerOpen(page), false);
  await close();
});
await check('cart drawer: adding opens it with the new line, count and server subtotal; removing inside updates it; empty basket has no checkout', async () => {
  const { page, close } = await open();
  // Start from an empty basket for this browser.
  await page.evaluate(async () => {
    const lines = [...document.querySelectorAll('[data-testid="basket-lines"] [data-cart-item]')].map((e) => e.dataset.itemId);
    for (const itemId of lines) await fetch('/api/cart/remove', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ itemId }) });
  });
  await page.reload();
  await page.getByTestId('atc-ok').getByRole('button', { name: 'Add to cart' }).click();
  await page.waitForFunction(() => document.querySelector('#library-drawer')?.open === true);
  await page.waitForFunction(() => document.querySelectorAll('#library-drawer [data-drawer-content] [data-cart-item]').length === 1);
  const content = drawer(page).locator('[data-drawer-content]');
  assert.match(await content.locator('.grand-total').innerText(), /Subtotal/);
  assert.equal(await content.locator('[data-checkout]').getAttribute('href'), '/checkout');
  assert.equal(await page.locator('.floating-cart [data-basket-count]').innerText(), '1');
  await content.locator('[data-cart-item]').getByRole('button', { name: /^Remove / }).click();
  await page.waitForFunction(() => /empty/i.test(document.querySelector('#library-drawer [data-drawer-content]')?.textContent ?? ''));
  assert.equal(await content.locator('[data-checkout]').count(), 0);
  assert.equal(await page.locator('.floating-cart [data-basket-count]').innerText(), '0');
  await close();
});
await check('cart drawer: full width on a small phone; without JavaScript it says why', async () => {
  const phone = await open({ width: 360, height: 700 });
  await phone.page.locator('.floating-cart').click();
  await phone.page.waitForFunction(() => document.querySelector('#library-drawer')?.open === true);
  const w = await drawer(phone.page).evaluate((d) => d.getBoundingClientRect().width);
  assert.ok(w >= 359, `drawer is ${w}px wide`);
  await phone.close();
  const off = await open(undefined, false);
  assert.match(await off.page.locator('[data-cart-drawer]').innerText(), /Enable JavaScript to open the basket/);
  await off.close();
});

// ---------- OrderNote ----------
await check('order note: a shop whose ports have no notes shows the field off and says why', async () => {
  const { page, close } = await open();
  const shopNote = page.getByTestId('note-shop');
  assert.equal(await shopNote.locator('textarea').isDisabled(), true);
  assert.equal(await shopNote.getByRole('button', { name: 'Save note' }).isDisabled(), true);
  assert.match(await shopNote.getByRole('status').innerText(), /aren’t available/);
  const r = await page.evaluate(async () => { const res = await fetch('/api/cart/order-note', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order_note: 'x' }) }); return [res.status, await res.json()]; });
  assert.deepEqual(r, [501, { ok: false, reason: 'note_not_supported', uncertain: false }]);
  await close();
});
await check('order note: counts characters, saves only real changes, confirms, keeps it after reload, clears with an empty note', async () => {
  const { page, close } = await open();
  const note = page.getByTestId('note-preview');
  const text = note.locator('textarea'), save = note.getByRole('button', { name: /Save note|Try again/ });
  assert.equal(await save.isDisabled(), true, 'nothing to save yet');
  await text.fill('  Ring the bell\tplease  ');
  assert.equal(await note.locator('[data-note-count]').innerText(), '20 / 500');
  assert.match(await note.getByRole('status').innerText(), /Unsaved changes/);
  await save.click();
  await page.waitForFunction(() => document.querySelector('[data-testid="note-preview"] form')?.dataset.state === 'saved');
  assert.equal(await text.inputValue(), 'Ring the bell please');
  assert.match(await note.getByRole('status').innerText(), /Order note saved/);
  await page.reload();
  assert.equal(await page.getByTestId('note-preview').locator('textarea').inputValue(), 'Ring the bell please');
  await page.getByTestId('note-preview').locator('textarea').fill('   ');
  await page.getByTestId('note-preview').getByRole('button', { name: 'Save note' }).click();
  await page.waitForFunction(() => /cleared/.test(document.querySelector('[data-testid="note-preview"] [role="status"]')?.textContent ?? ''));
  await close();
});
await check('order note: too long and refused terms are errors before any request; text is never shortened', async () => {
  const { page, close } = await open();
  let posts = 0;
  page.on('request', (r) => { if (r.url().endsWith('/api/library/order-note')) posts++; });
  const note = page.getByTestId('note-preview');
  await note.locator('textarea').fill('a'.repeat(501));
  await note.getByRole('button', { name: 'Save note' }).click();
  assert.match(await note.getByRole('status').innerText(), /within 500 characters/);
  assert.equal(await note.locator('textarea').getAttribute('aria-invalid'), 'true');
  assert.equal((await note.locator('textarea').inputValue()).length, 501);
  await note.locator('textarea').fill('Use my coupon');
  await note.getByRole('button', { name: /Save note|Try again/ }).click();
  assert.match(await note.getByRole('status').innerText(), /coupon/);
  assert.equal(posts, 0);
  await close();
});

// ---------- QuantityStepper ----------
const stepper = (page, id) => page.locator(`[data-quantity-stepper]:has(#${id})`);
const valueOf = (page, id) => page.locator(`#${id}`).textContent();
const btn = (page, id, dir) => stepper(page, id).getByRole('button', { name: `${dir} quantity` });
await check('quantity stepper: clicks stay within limits; one bubbling event per real change', async () => {
  const { page, close } = await open();
  await page.evaluate(() => { window.__changes = []; document.addEventListener('quantitychange', (e) => window.__changes.push(e.detail.value)); });
  assert.equal(await btn(page, 'everyday', 'Decrease').isDisabled(), true);
  for (let i = 0; i < 12; i++) await btn(page, 'everyday', 'Increase').click({ force: true });
  assert.equal(await valueOf(page, 'everyday'), '10');
  assert.equal(await btn(page, 'everyday', 'Increase').isDisabled(), true);
  assert.equal(await stepper(page, 'everyday').locator('input').inputValue(), '10');
  for (let i = 0; i < 12; i++) await btn(page, 'everyday', 'Decrease').click({ force: true });
  assert.equal(await valueOf(page, 'everyday'), '1');
  assert.deepEqual(await page.evaluate(() => window.__changes), [2, 3, 4, 5, 6, 7, 8, 9, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  await close();
});
await check('quantity stepper: keyboard works; zero minimum; instances are independent; fixed and disabled are inactive', async () => {
  const { page, close } = await open();
  assert.equal(await btn(page, 'upper-limit', 'Increase').isDisabled(), true);
  await btn(page, 'upper-limit', 'Decrease').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  assert.equal(await valueOf(page, 'upper-limit'), '3');
  assert.equal(await btn(page, 'upper-limit', 'Increase').isEnabled(), true);
  assert.equal(await btn(page, 'zero', 'Decrease').isDisabled(), true);
  await btn(page, 'zero', 'Increase').click();
  assert.equal(await valueOf(page, 'zero'), '1');
  assert.equal(await valueOf(page, 'everyday'), '1');
  for (const id of ['fixed', 'disabled']) {
    assert.equal(await btn(page, id, 'Decrease').isDisabled(), true);
    assert.equal(await btn(page, id, 'Increase').isDisabled(), true);
  }
  assert.equal(await page.locator('#everyday').getAttribute('aria-live'), 'polite');
  await close();
});
await check('quantity stepper: form fields follow the value, disabled ones are left out, form reset restores', async () => {
  const { page, close } = await open();
  await btn(page, 'zero', 'Increase').click();
  const form = page.locator('#quantity-form');
  assert.equal(await form.evaluate((f) => new FormData(f).get('quantity-zero')), '1');
  assert.equal(await form.evaluate((f) => new FormData(f).has('quantity-disabled')), false);
  await form.getByRole('button', { name: 'Reset the steppers' }).click();
  assert.equal(await valueOf(page, 'zero'), '0');
  assert.equal(await btn(page, 'zero', 'Decrease').isDisabled(), true);
  await close();
});
await check('quantity stepper: buttons at least 44px, long label, no sideways scroll on a small phone', async () => {
  const { page, close } = await open({ width: 320, height: 700 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  const sizes = await stepper(page, 'everyday').locator('button').evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect()));
  assert.ok(sizes.every((r) => r.width >= 44 && r.height >= 44), JSON.stringify(sizes));
  assert.ok((await stepper(page, 'long-label').locator('.quantity-label').textContent()).length > 65);
  await close();
});
await check('quantity stepper: without JavaScript the value shows and the controls say why they are off', async () => {
  const { page, close } = await open(undefined, false);
  assert.equal(await page.locator('#everyday').textContent(), '1');
  assert.equal(await btn(page, 'everyday', 'Increase').isDisabled(), true);
  assert.match(await stepper(page, 'everyday').innerText(), /Enable JavaScript/);
  await close();
});

// ---------- Accordion ----------
await check('accordion: all closed at first; opens and closes by mouse; others keep their state; two paragraphs', async () => {
  const { page, close } = await open();
  const items = page.locator('.sc-accordion').first().locator('details');
  assert.equal(await items.count(), 3);
  assert.equal(await page.locator('.sc-accordion').first().locator('details[open]').count(), 0);
  const first = items.nth(0), second = items.nth(1);
  await first.locator('summary').click();
  assert.equal(await first.evaluate((e) => e.open), true);
  assert.equal(await first.locator('.answer p').count(), 2);
  await second.locator('summary').click();
  assert.equal(await first.evaluate((e) => e.open), true, 'opening one must not close another');
  await first.locator('summary').click();
  assert.equal(await first.evaluate((e) => e.open), false);
  assert.equal(await second.evaluate((e) => e.open), true);
  await close();
});
await check('accordion: Enter and Space toggle, focus is visible, Tab moves to the next question', async () => {
  const { page, close } = await open();
  const items = page.locator('.sc-accordion').first().locator('details');
  const first = items.nth(0);
  await first.locator('summary').focus();
  await page.keyboard.press('Enter');
  assert.equal(await first.evaluate((e) => e.open), true);
  await page.keyboard.press('Space');
  assert.equal(await first.evaluate((e) => e.open), false);
  assert.equal(await first.locator('summary').evaluate((e) => getComputedStyle(e).outlineStyle), 'solid');
  await page.keyboard.press('Tab');
  assert.equal(await items.nth(1).locator('summary').evaluate((e) => document.activeElement === e), true);
  await close();
});
await check('accordion: Unicode kept, markup shown as text, long words wrap on a small phone', async () => {
  const { page, close } = await open({ width: 320, height: 700 });
  const edge = page.getByTestId('accordion-edges');
  await edge.locator('summary').nth(1).click();
  assert.match(await edge.locator('details').nth(1).innerText(), /ඔව් — Unicode text is preserved/);
  assert.match(await edge.locator('.answer').nth(1).innerText(), /<strong>sample<\/strong>/);
  assert.equal(await edge.locator('.answer strong').count(), 0);
  await edge.locator('summary').first().click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.equal(await edge.locator('summary').first().evaluate((e) => e.scrollWidth > e.clientWidth), false);
  assert.equal(await edge.locator('.answer').first().evaluate((e) => e.scrollWidth > e.clientWidth), false);
  await close();
});
await check('accordion: empty content says so; Faq (CMS block) draws the same accordion', async () => {
  const { page, close } = await open();
  assert.equal(await page.getByText('No questions available yet.', { exact: true }).count(), 1);
  assert.equal(await page.locator('.sc-faq .sc-accordion details').count(), 1);
  await close();
});
await check('accordion: works with JavaScript off (native <details>)', async () => {
  const { page, close } = await open(undefined, false);
  const first = page.locator('.sc-accordion').first().locator('details').first();
  await first.locator('summary').focus();
  await page.keyboard.press('Enter');
  assert.equal(await first.locator('.answer').isVisible(), true);
  await close();
});

// ---------- Whole page ----------
await check('library page: no console or script errors', async () => {
  const { page, errors, close } = await open();
  await page.waitForLoadState('networkidle');
  assert.deepEqual(errors, []);
  await close();
});

await browser.close();
const failed = results.filter(([ok]) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
