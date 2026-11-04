#!/usr/bin/env node
/*
 * Smoke test: a shopper adds two vests (deal applies) and completes a MOCK checkout, end to end, over HTTP.
 * With GA_MEASUREMENT_ID set on the site it also checks the GA4 ecommerce events are on the pages.
 * Uses only Node built-ins (no browser). Run it against a site that uses the mock adapter:
 *
 *   node scripts/smoke-checkout.mjs                       # http://127.0.0.1:4321
 *   node scripts/smoke-checkout.mjs http://127.0.0.1:4400 # another address
 *
 * It works with the mock adapter (mock PAYable page), and with the connector adapter pointed at the local connector
 * harness (connector/harness) or the local test ERPNext (infra/erpnext, stand-in payment page). It refuses a live site and any real payment gateway. Exit code 0 = every step passed.
 */
const base = (process.argv[2] ?? process.env.SMOKE_URL ?? 'http://127.0.0.1:4321').replace(/\/+$/, '');
const jar = new Map();
let step = 0;

function remember(res) {
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [pair] = c.split(';');
    const i = pair.indexOf('=');
    jar.set(pair.slice(0, i), pair.slice(i + 1));
  }
}
const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');

async function http(method, path, form) {
  const res = await fetch(path.startsWith('http') ? path : base + path, {
    method,
    redirect: 'manual',
    headers: {
      cookie: cookie(),
      ...(form ? { 'content-type': 'application/x-www-form-urlencoded', origin: base } : {}),
    },
    body: form ? new URLSearchParams(form).toString() : undefined,
  });
  remember(res);
  const text = res.status >= 300 && res.status < 400 ? '' : await res.text();
  return { status: res.status, location: res.headers.get('location'), text };
}

function ok(cond, what, detail = '') {
  step += 1;
  if (!cond) {
    console.error(`FAIL ${step}. ${what}${detail ? `\n   ${detail}` : ''}`);
    process.exit(1);
  }
  console.log(`ok   ${step}. ${what}`);
}

const ready = await http('GET', '/readyz');
const info = JSON.parse(ready.text || '{}');
ok(ready.status === 200 && info.environment !== 'live', `site is ready (${info.adapter} adapter, ${info.environment}) and is not live`, ready.text);

const home = await http('GET', '/');
ok(home.status === 200 && home.text.includes('/products/'), 'home page lists products');

// Two vests in one size and colour: the "any 2 vests" deal applies (Classic Crew Vest is LKR 1,290 each, 2 for LKR 2,290).
const product = await http('GET', '/products/co-classic-crew-vest');
ok(product.status === 200 && product.text.includes('Add to cart'), 'product page has an add-to-cart form');
const ga = /data-ga-event/.test(product.text);
if (ga) ok(product.text.includes('"view_item"'), 'GA: product page sends view_item');

const add = await http('POST', '/api/cart/lines', { handle: 'co-classic-crew-vest', qty: '2', 'option.Colour': 'White', 'option.Size': 'M', 'option.Pack': 'Single', back: '/products/co-classic-crew-vest' });
ok(add.status === 303 && add.location?.includes('added=1'), 'adding two vests (White / M) works', `${add.status} ${add.location}`);

const cart = await http('GET', '/cart');
ok(cart.text.includes('Classic Crew Vest') && cart.text.includes('LKR 2,290') && cart.text.includes('2,580'), 'cart shows 2 vests: LKR 2,580, deal total LKR 2,290');
if (ga) ok(cart.text.includes('"view_cart"'), 'GA: cart page sends view_cart');

const form = await http('GET', '/checkout');
if (ga) ok(form.text.includes('"begin_checkout"'), 'GA: checkout sends begin_checkout');
const handoff = await http('POST', '/checkout', {
  name: 'Asha Perera', mobile: '077 123 4567', email: 'asha@example.com',
  // Everyone gives a billing address (DC, 4 Nov); "same as billing" (ticked by default) uses it for delivery too.
  billLine1: '1 Galle Road', billLine2: '', billCity: 'Colombo', billDistrict: 'Colombo', sameAsBilling: '1',
  line1: '1 Galle Road', line2: '', city: 'Colombo', district: 'Colombo', payment: 'card', notes: '',
});
const quoteId = handoff.text.match(/name="quoteId" value="([^"]+)"/)?.[1];
ok(handoff.status === 200 && !!quoteId, 'the one-step checkout is accepted and hands over to payment', String(handoff.status));
if (ga) ok(handoff.text.includes('add_shipping_info') && handoff.text.includes('add_payment_info'), 'GA: hand-off sends the delivery and payment steps');

const pay = await http('POST', '/checkout/pay', { quoteId });
// The local test ERPNext's stand-in payment page (infra/erpnext): the site redirects the shopper there.
const STANDIN = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/api\/method\/surge_site_connector\.standin\.pay\?ref=[0-9a-f]{20}$/;
let paid;
if (pay.status === 303 && pay.location && !pay.location.startsWith('/')) {
  ok(STANDIN.test(pay.location), `payment uses the local ERP's stand-in (${pay.location})`, 'refusing: this looks like a real payment gateway');
  const hosted = await http('GET', pay.location);
  ok(hosted.status === 200 && hosted.text.includes('standin-pay'), 'the stand-in shows its pay page');
  paid = await http('POST', pay.location.split('?')[0], { ref: new URL(pay.location).searchParams.get('ref'), outcome: 'paid' });
} else {
  const payload = pay.text.match(/data-payload="([^"]+)"/)?.[1]?.replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  ok(pay.status === 200 && !!payload, 'payment page carries the gateway payload', String(pay.status));
  const p = JSON.parse(payload);

  // The gateway's SDK script (other scripts, such as an analytics tag, are not the gateway).
  const scripts = [...pay.text.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
  const sdk = scripts.find((s) => /sdk/i.test(s)) ?? scripts[0] ?? '';
  const harness = sdk.endsWith('/_harness/sdk.js') ? new URL(sdk).origin : null;
  ok(sdk === '/mock-gateway/sdk.js' || !!harness, `payment uses a test gateway (${sdk})`, 'refusing: this looks like a real payment gateway');
  const hosted = harness
    ? await http('GET', `${harness}/_harness/pay?ref=${p.invoiceId}`)
    : await http('GET', `/mock-gateway/pay?ref=${p.invoiceId}&cv=${p.checkValue}`);
  ok(hosted.status === 200 && /mock-pay|harness-pay/.test(hosted.text), 'the test gateway shows its pay page');

  const before = await http('GET', p.returnUrl.replace(/^https?:\/\/[^/]+/, ''));
  ok(before.text.includes('data-status="awaiting_payment"'), 'before paying, the order is only awaiting payment');

  paid = harness
    ? await http('POST', `${harness}/_harness/pay`, { ref: p.invoiceId, outcome: 'paid' })
    : await http('POST', '/mock-gateway/pay', { ref: p.invoiceId, cv: p.checkValue, outcome: 'paid' });
}
ok(paid.status === 303 && !!paid.location, 'paying sends the shopper back to the shop');

let result = await http('GET', paid.location.replace(/^https?:\/\/[^/]+/, ''));
// The return page sends a confirmed order on to its order page.
if (result.status === 303 && result.location) result = await http('GET', result.location.replace(/^https?:\/\/[^/]+/, ''));
const number = result.text.match(/data-testid="order-number"[^>]*>([^<]+)</)?.[1];
ok(result.text.includes('data-status="confirmed"') && !!number, `order is confirmed (${number})`, `${result.status} ${result.location ?? ""} ${(result.text.match(/data-status="[^"]+"/) ?? [""])[0]}`);

if (ga) ok(result.text.includes('"purchase"') && result.text.includes(number), 'GA: confirmed order page sends purchase with the order number');
ok(result.text.includes('2,740'), 'order total is LKR 2,740 (2,290 after the deal + 450 courier)');

const after = await http('GET', '/cart');
ok(!after.text.includes('Classic Crew Vest'), 'the cart is empty after the order');

console.log(`\nPASS: checkout end to end against ${base}`);
