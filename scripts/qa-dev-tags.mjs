/*
 * Dev tags check (the data-sc-id debug attributes the browser extension uses to turn a click into a ticket).
 * For each page it checks, with tags ON (through a signed dev link):
 *   - the page's key parts are tagged (the list below),
 *   - every link, button and form field sits inside a tagged part,
 *   - no tag is used twice on one page (repeated items carry an index, like product-card-3),
 * and with tags OFF (a fresh browser): no data-sc-id at all.
 * The signed-in pages (SIGNED_IN below) are checked in a second tagged browser that first creates a throw-away account
 * (a random @example.com email and 077 number; local or demo shops only), checks the unconfirmed-email pages
 * (UNVERIFIED below), confirms the email through the mock's demo link (no email leaves a demo shop), and saves two
 * addresses (the first is the default billing and shipping one) before the checkout page. Signed out they redirect to
 * the sign-in page, which the tags-off check then covers.
 * With --write it also writes docs/dev-tags.md, the tag map (tag, page, what it is).
 * Uses the Chromium Playwright already installed (no download).
 *
 *   node --env-file=.env scripts/qa-dev-tags.mjs http://127.0.0.1:4351 [--write]
 */
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { findChromium } from './qa-browser.mjs';

const base = (process.argv[2] ?? 'http://127.0.0.1:4351').replace(/\/+$/, '');
const write = process.argv.includes('--write');
const secret = process.env.DEV_TAG_SECRET;
if (!secret) throw new Error('DEV_TAG_SECRET is not set (run with node --env-file=.env)');
const siteId = JSON.parse(readFileSync(new URL('../site.config.json', import.meta.url), 'utf8')).id;

// Pages and the tags each must have (the shell's tags are checked on every page).
const SHELL = ['announcement', 'header', 'header__logo', 'header__cart', 'main', 'footer'];
const PAGES = {
  '/': ['quick-links'],
  '/collections/vests': ['listing-header', 'toolbar', 'toolbar__filter', 'toolbar__sort', 'product-grid', 'product-card-1', 'filter-drawer'],
  '/collections/sale': ['sale-intro', 'sale-tabs', 'product-grid'],
  '/search?q=vest': ['product-grid'],
  '/products/co-classic-crew-vest': ['add-to-cart', 'size-guide-dialog'],
  '/pages/innerwear-deals': [],
  '/pages/faq': [],
  '/pages/size-guide': [],
  '/pages/contact': ['contact-form'],
  '/pages/track-order': [],
  '/policies/refund-policy': [],
  '/cart': [],
  '/checkout': [],
  '/account/login': ['account-header', 'account-tabs', 'sign-in-form', 'sign-in-form__submit'],
  '/account/register': ['account-header', 'account-tabs', 'register-form', 'register-form__submit'],
  '/account/reset': ['page-header', 'reset-form', 'reset-form__submit'],
  '/account/verify?token=not-a-real-token': ['page-header', 'verify', 'verify__dead-link', 'verify__account'],
  '/account/setup': ['page-header', 'setup', 'setup-dead', 'setup-dead__notice', 'setup-dead__forgot', 'setup__back'],
  '/account/setup?token=not-a-real-token': ['page-header', 'setup', 'setup-dead', 'setup-dead__notice', 'setup-dead__forgot'],
  '/does-not-exist': [],
};
// Signed in, email not confirmed yet (checked first, before the link is opened). "#unconfirmed" only names the case.
const UNVERIFIED = {
  '/account#unconfirmed': ['page-header', 'verify-email', 'verify-email__resend', 'account-orders'],
  '/checkout#unconfirmed': ['checkout-verify', 'verify-email', 'verify-email__resend'],
};
const SIGNED_IN = {
  '/account': ['page-header', 'account-orders', 'account-profile', 'account-profile__edit', 'account-addresses', 'account-addresses__manage'],
  '/account/profile': ['page-header', 'account-profile-form', 'account-profile-form__first-name', 'account-profile-form__last-name', 'account-profile-form__submit', 'change-password-form', 'change-password-form__submit'],
  '/account/addresses': ['page-header', 'addresses-list', 'address-1', 'address-1__edit', 'address-1__delete', 'address-1__default', 'address-2__default-shipping', 'address-2__default-billing', 'address-form', 'address-form__submit'],
  '/checkout': ['checkout', 'checkout-contact', 'checkout-billing', 'checkout-delivery', 'checkout-same-as-billing', 'checkout-payment', 'place-order'],
};

const { chromium } = createRequire(import.meta.url)('playwright-core');
const browser = await chromium.launch({ executablePath: findChromium() });
const exp = Math.floor(Date.now() / 1000) + 600;
const sig = createHmac('sha256', secret).update(`dev-tags:${siteId}:${exp}`).digest('base64url');

const on = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const tagged = await on.newPage();
const link = await tagged.goto(`${base}/dev-tags?site=${siteId}&exp=${exp}&sig=${sig}`);
assert.ok(link && link.ok(), 'the signed dev link was refused');
const off = await (await browser.newContext()).newPage();

// A signed-in, tagged browser: a fresh account with two saved addresses.
const member = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
assert.ok((await member.goto(`${base}/dev-tags?site=${siteId}&exp=${exp}&sig=${sig}`))?.ok(), 'the signed dev link was refused');
const n = String(Date.now()).slice(-7);
await member.goto(`${base}/account/register`);
await member.fill('#f-email', `qa-${n}@example.com`);
await member.fill('#f-mobile', `077${n}`);
await member.fill('#f-firstName', 'QA');
await member.fill('#f-lastName', 'Tester');
await member.fill('#f-password', 'qa password 1');
await member.fill('#f-confirmPassword', 'qa password 1');
await member.check('input[name=consent]');
await member.click('form[action="/account/register"] button[type=submit]');
// Sign-up signs nobody in (it never tells whether the email had an account): "Check your email", then sign in.
await member.waitForSelector('text=Check your email');
await member.goto(`${base}/account/login`);
await member.fill('#f-login', `qa-${n}@example.com`);
await member.fill('#f-password', 'qa password 1');
await Promise.all([member.waitForURL(`${base}/account`), member.click('form[action="/account/login"] button[type=submit]')]);
// A basket, so /checkout shows its form (or, unconfirmed, the reminder) instead of "your basket is empty".
const added = await member.request.post(`${base}/api/cart/lines`, {
  form: { handle: 'co-classic-crew-vest', qty: '1', 'option.Colour': 'White', 'option.Size': 'M', 'option.Pack': 'Single', back: '/cart' },
  headers: { origin: base }, maxRedirects: 0,
});
assert.equal(added.status(), 303, 'adding to the basket failed');

let failures = 0;
const map = [];
async function check(path, wanted, page) {
  const problems = [];
  const url = base + path.split('#')[0];
  await page.goto(url);
  const landed = new URL(page.url()).pathname;
  if (landed !== path.split(/[?#]/)[0]) problems.push(`redirected to ${landed}`);
  const found = await page.evaluate(() => {
    const tags = [...document.querySelectorAll('[data-sc-id]')].map((e) => ({ id: e.getAttribute('data-sc-id'), what: e.getAttribute('aria-label') || e.tagName.toLowerCase() }));
    const loose = [...document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, summary')]
      .filter((e) => !e.closest('[data-sc-id]'))
      .map((e) => `${e.tagName.toLowerCase()} "${(e.textContent || e.getAttribute('aria-label') || e.getAttribute('name') || '').trim().slice(0, 40)}"`);
    return { tags, loose };
  });
  const names = found.tags.map((t) => t.id.split(':')[1]);
  for (const w of [...SHELL, ...wanted]) if (!names.includes(w)) problems.push(`missing tag "${w}"`);
  const dupes = [...new Set(names.filter((n, i) => names.indexOf(n) !== i))];
  if (dupes.length) problems.push(`used twice: ${dupes.join(', ')}`);
  if (found.loose.length) problems.push(`not inside a tagged part: ${found.loose.slice(0, 5).join('; ')}${found.loose.length > 5 ? ` (+${found.loose.length - 5})` : ''}`);
  if (found.tags.some((t) => !t.id.startsWith(`${siteId}:`))) problems.push('a tag does not start with the site id');

  await off.goto(url);
  const leaked = await off.evaluate(() => document.querySelectorAll('[data-sc-id]').length);
  if (leaked) problems.push(`${leaked} tags shown with tags off`);

  if (problems.length) failures++;
  console.log(`${problems.length ? 'FAIL' : 'pass'}  ${path}  (${found.tags.length} tags)${problems.map((p) => `\n      ${p}`).join('')}`);
  for (const t of found.tags) map.push([t.id.split(':')[1], path.split(/[?#]/)[0], t.what]);
}

for (const [path, wanted] of Object.entries(UNVERIFIED)) await check(path, wanted, member);

// Confirm the email with the demo link the mock shows on /account (mock adapter only: no email is sent).
await member.goto(`${base}/account`);
const verifyLink = await member.getAttribute('[data-testid="dev-verify-link"]', 'href');
assert.ok(verifyLink, 'no demo confirmation link on /account (is this the mock adapter?)');
await member.goto(verifyLink);
assert.ok(await member.isVisible('text=Your email is confirmed'), 'the confirmation link did not confirm the email');
for (const [line1, city] of [['1 QA Road', 'Colombo'], ['2 QA Road', 'Kandy']]) {
  await member.goto(`${base}/account/addresses`);
  await member.fill('#f-line1', line1);
  await member.fill('#f-city', city);
  await member.selectOption('#f-district', city);
  await Promise.all([member.waitForURL(/done=added/), member.click('form.address-form button[type=submit]')]);
}

for (const [path, wanted] of Object.entries(PAGES)) await check(path, wanted, tagged);
for (const [path, wanted] of Object.entries(SIGNED_IN)) await check(path, wanted, member);

await browser.close();

if (write) {
  mkdirSync(new URL('../docs/', import.meta.url), { recursive: true });
  const seen = new Set();
  const rows = map.filter(([tag, page]) => !seen.has(`${tag}|${SHELL.includes(tag) ? '*' : page}`) && seen.add(`${tag}|${SHELL.includes(tag) ? '*' : page}`));
  const lines = rows.map(([tag, page, what]) => `| \`${tag}\` | ${SHELL.includes(tag) ? 'every page' : page} | ${what} |`);
  writeFileSync(new URL('../docs/dev-tags.md', import.meta.url),
    `# Dev tags\n\nDebug attributes (\`data-sc-id="${siteId}:<tag>:<page>"\`), shown only to a browser that opened a signed dev link. ` +
    `Written by \`scripts/qa-dev-tags.mjs --write\`; do not edit by hand.\n\n| Tag | Page | Element |\n|---|---|---|\n${lines.join('\n')}\n`);
  console.log(`wrote docs/dev-tags.md (${rows.length} tags)`);
}
console.log(failures ? `\n${failures} page(s) failed` : '\nall pages pass');
process.exit(failures ? 1 : 0);
