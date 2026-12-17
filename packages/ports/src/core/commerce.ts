import { createHmac, randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import {
  LIMITS,
  MOBILE_SIGN_IN,
  PortsError,
  addToCartSchema,
  addressRoleSchema,
  addressSchema,
  changePasswordSchema,
  contactSchema,
  fulfilmentSchema,
  normalizeMobile,
  parseInput,
  passwordResetRequestSchema,
  registerSchema,
  resetPasswordSchema,
  setupAccountSchema,
  signInSchema,
  trackOrderSchema,
  startPaymentSchema,
  updateCartSchema,
  updateProfileSchema,
  verifyEmailSchema,
  type Address,
  type Cart,
  type Contact,
  type Customer,
  type DeliveryOption,
  type Order,
  type OrderProgress,
  type Ports,
  type Product,
  type Quote,
  type ShopperContext,
  type SignInResult,
  type StartedPayment,
} from '../contract.ts';
import { optionsLabel, sellables, type Catalogue, type CatalogueItem, type CustomerUpsert, type ErpBackend } from './backend.ts';
import { applyFilters, facetsOf, matchesSearch, sortProducts } from './browse.ts';
import { uuidv7 } from './uuid7.ts';
import { activeDeals, applyDeals, dealLines } from './deals.ts';
import type { AddressRecord, CartRecord, CustomerRecord, CustomerSyncRecord, OrderRecord, PasswordHash, SessionRecord, Store } from './store.ts';

export interface Mailer {
  send(msg: { to: string; subject: string; text: string }): Promise<void>;
}

export interface CommerceOptions {
  adapter: 'mock' | 'storefront';
  backend: ErpBackend;
  store: Store;
  mailer: Mailer;
  currency: string;
  country: string;
  /** Friendly order number prefix, e.g. TST gives TST-10001. */
  orderPrefix: string;
  shopName: string;
  /** The site's own public address (from configuration, never from a request). Return URLs and order links must use it. */
  siteOrigin: string;
  /** `none`: guest checkout only. `email-code`: a 6-digit code by email. `password`: accounts with email/mobile and a password. */
  signIn: 'none' | 'email-code' | 'password';
  fulfilmentKinds: ('delivery' | 'pickup')[];
  /** At least 32 characters. Signs guest order links and sign-in codes. */
  secret: string;
  /** The shop's time zone (IANA, site.config locale.timeZone): its calendar for payment days and deal days. Default Asia/Colombo. */
  timeZone?: string;
  /** How long the catalogue is cached, in ms. */
  catalogueTtlMs?: number;
  /** Where alerts about orders that need a person go (paid but refused by the ERP, late payments). Optional. */
  staffEmail?: string | null;
  /**
   * The names shoppers know products by, by product uid (for example a CMS title), where they differ from the ERP's.
   * Used wherever the shop names a product to a shopper: order lines (stored with the order) and stock messages.
   */
  displayNames?: () => Promise<Map<string, string>>;
  /** Return the sign-in code and the password reset link to the caller (mock only, never for real shoppers). */
  exposeDevCodes?: boolean;
  /**
   * How long an account change waits for the ERP customer sync before answering the shopper anyway (ms, default 1500).
   * The change is saved first either way; a slow or failed sync carries on in the background or is queued.
   */
  syncWaitMs?: number;
  /** Password sign-in with the mobile number too. Default: MOBILE_SIGN_IN (off for now, DN-15: email only). */
  mobileSignIn?: boolean;
  now?: () => Date;
}

const minutes = (n: number) => n * 60_000;
/** How long after a decline or time-out we still look for a late payment. */
const LATE_PAYMENT_WINDOW_MS = 48 * 60 * 60_000;
/** A basket marked "being paid" with no order after this long was left by a crash mid-way (startPayment takes seconds). */
const STUCK_CHECKOUT_MS = 2 * 60_000;
/** How many orders one settlePending run looks at. */
const SETTLE_BATCH = 200;
const SIGN_IN_CODES_PER_HOUR = 5;
/** Per session, per hour. */
const REGISTERS_PER_HOUR = 5;
const RESET_REQUESTS_PER_HOUR = 5;
/** Reset emails one account gets per hour; beyond this the request still answers 'sent' but nothing is mailed. */
const RESET_EMAILS_PER_HOUR = 3;
/** Account setup tries (the "Set your password" form, DN-16), per session, per hour. */
const SETUPS_PER_HOUR = 10;
/** Customer sync retries: 30 s after the first failure, doubling, at most 6 hours apart. */
const SYNC_RETRY_FIRST_MS = 30_000;
const SYNC_RETRY_MAX_MS = 6 * 60 * 60_000;
/** scrypt cost (Node's defaults: about 16 MB and a few tens of ms per hash). */
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 } as const;

function scryptAsync(password: string, salt: Buffer, keylen: number, cost: { N: number; r: number; p: number }): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, keylen, { N: cost.N, r: cost.r, p: cost.p, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

async function hashPassword(password: string): Promise<PasswordHash> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, SCRYPT.keylen, SCRYPT);
  return { algo: 'scrypt', salt: salt.toString('base64'), hash: key.toString('base64'), ...SCRYPT };
}

async function checkPassword(password: string, h: PasswordHash): Promise<boolean> {
  const want = Buffer.from(h.hash, 'base64');
  const got = await scryptAsync(password, Buffer.from(h.salt, 'base64'), h.keylen, h);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Checked against when no account matches, so a wrong login takes as long as a wrong password. */
let dummyHash: Promise<PasswordHash> | null = null;
/** ERP refusals that will never succeed on retry: a paid order with one of these needs a person. */
const PERMANENT_REFUSALS = new Set(['erp_refused', 'out_of_stock', 'not_purchasable', 'invalid_input']);

/**
 * The commerce core: the rules every adapter shares. It keeps shopper state in `store` and asks
 * `backend` (mock or the ERP connector) only for catalogue, prices, payments and placing orders.
 */
/** The calendar day (YYYY-MM-DD) of a moment in a time zone. */
export function shopDay(at: string | Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
}

export function createCommerce(opts: CommerceOptions): Ports {
  if (!opts.secret || opts.secret.length < 32) throw new Error('ports: secret must be at least 32 characters');
  const siteOrigin = new URL(opts.siteOrigin).origin;
  const { backend, store } = opts;
  const mobileSignIn = opts.mobileSignIn ?? MOBILE_SIGN_IN;
  const now = opts.now ?? (() => new Date());
  const ttl = opts.catalogueTtlMs ?? 30_000;
  let cached: { at: number; data: Catalogue } | null = null;

  // ------------------------------------------------------------------ helpers

  async function catalogue(): Promise<Catalogue> {
    const t = now().getTime();
    if (cached && t - cached.at < ttl) return cached.data;
    try {
      cached = { at: t, data: await backend.catalogue() };
    } catch (err) {
      if (cached) return cached.data; // keep serving the last good catalogue
      throw unreachable(err);
    }
    return cached.data;
  }

  function unreachable(err: unknown): PortsError {
    if (err instanceof PortsError) return err;
    return new PortsError('erp_unreachable', 'The shop system is not answering right now. Please try again in a minute.', 503);
  }

  const publicProduct = ({ sellableQty: _hidden, variants, ...item }: CatalogueItem): Product => {
    // An ERP promotion's badge ends after its last day (the catalogue is cached, so it is checked here, on the shop's day).
    const p = item.dealLabel?.validTo && item.dealLabel.validTo < today() ? { ...item, dealLabel: null } : item;
    return variants ? { ...p, variants: variants.map(({ sellableQty: _v, ...v }) => v) } : p;
  };

  async function session(ctx: ShopperContext): Promise<SessionRecord> {
    if (!ctx?.sessionId || ctx.sessionId.length < 16) throw new PortsError('forbidden', 'No shopper session.', 401);
    const found = await store.getSession(ctx.sessionId);
    if (found) return found;
    const fresh: SessionRecord = { id: ctx.sessionId, cartId: null, customerId: null, contact: null, fulfilmentId: null };
    await store.saveSession(fresh);
    return fresh;
  }

  /** The session's open cart, creating one when there is none or the old one was ordered. */
  async function openCart(s: SessionRecord): Promise<CartRecord> {
    if (s.cartId) {
      const c = await store.getCart(s.cartId);
      if (c && c.status === 'checking_out' && !c.pendingOrderId && now().getTime() - new Date(c.updatedAt).getTime() > STUCK_CHECKOUT_MS) {
        // Flipped to "being paid" but no order was ever made (the server stopped mid-way): the basket is open again.
        const reopened = await store.withLock(`cart:${c.id}`, async () => {
          const fresh = await store.getCart(c.id);
          if (fresh && fresh.status === 'checking_out' && !fresh.pendingOrderId) {
            fresh.status = 'open';
            fresh.updatedAt = now().toISOString();
            await store.saveCart(fresh);
          }
          return fresh;
        });
        if (reopened && reopened.status !== 'ordered') return reopened;
      } else if (c && c.status !== 'ordered') return c;
    }
    const c: CartRecord = { id: randomUUID(), status: 'open', lines: [], revision: 0, updatedAt: now().toISOString() };
    await store.saveCart(c);
    s.cartId = c.id;
    await store.saveSession(s);
    return c;
  }

  const tz = opts.timeZone ?? 'Asia/Colombo';
  const today = () => shopDay(now(), tz);

  async function viewCart(c: CartRecord): Promise<Cart> {
    const cat = await catalogue();
    const byUid = sellables(cat.products);
    const lines = c.lines.flatMap((l) => {
      const s = byUid.get(l.uid);
      if (!s) return []; // no longer listed: drop it from the view
      const p = s.product;
      return [{ lineId: l.lineId, uid: l.uid, productUid: p.uid, handle: p.handle, title: p.title, options: s.options, vendor: p.vendor ?? null, qty: l.qty, unitMinor: s.priceMinor, compareAtMinor: s.compareAtMinor, lineMinor: s.priceMinor * l.qty, image: p.images[0] ?? null }];
    });
    const subtotalMinor = lines.reduce((n, l) => n + l.lineMinor, 0);
    // Multi-buy deals, worked out here on the server. At checkout the backend prices the basket itself (the mock with
    // this same rule, the ERP with its own Pricing Rules) and that quote is what the shopper pays.
    const deals = applyDeals(dealLines(lines, byUid), activeDeals(cat.deals, today()));
    return {
      id: c.id,
      lines,
      itemCount: lines.reduce((n, l) => n + l.qty, 0),
      subtotalMinor,
      currency: opts.currency,
      editable: c.status === 'open',
      discounts: deals.discounts,
      discountMinor: deals.discountMinor,
      totalMinor: subtotalMinor - deals.discountMinor,
      nudges: deals.nudges,
    };
  }

  async function editableCart(ctx: ShopperContext) {
    const s = await session(ctx);
    let c = await openCart(s);
    if (c.status === 'checking_out' && c.pendingOrderId) {
      // Maybe the shopper left the payment page: settle (or expire) that order, which can reopen the basket.
      await store.withLock(`order:${c.pendingOrderId}`, async () => {
        const o = await store.getOrder(c.pendingOrderId!);
        if (o) await settle(o);
      });
      c = await openCart(s);
    }
    if (c.status !== 'open') {
      throw new PortsError('cart_closed', 'This basket is being paid for. Finish or cancel that payment first.', 409);
    }
    return { s, c };
  }

  async function saveCart(c: CartRecord) {
    c.revision += 1;
    c.updatedAt = now().toISOString();
    await store.saveCart(c);
    await store.releaseHold(c.id); // any change to the cart drops its stock hold; quoteCheckout makes a new one
  }

  async function deliveryOptions(): Promise<DeliveryOption[]> {
    let all: DeliveryOption[];
    try {
      all = await backend.deliveryOptions();
    } catch (err) {
      throw unreachable(err);
    }
    return all.filter((o) => opts.fulfilmentKinds.includes(o.kind));
  }

  const sign = (purpose: string, value: string) =>
    createHmac('sha256', opts.secret).update(`${purpose}:${value}`).digest('base64url');

  function sameSecret(a: string, b: string): boolean {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
  }

  const orderView = (o: OrderRecord): Order => ({
    orderId: o.orderId,
    number: o.number,
    status: o.status,
    lines: o.lines,
    ...(o.subtotalMinor !== undefined ? { subtotalMinor: o.subtotalMinor, discountMinor: o.discountMinor ?? 0, deliveryMinor: o.deliveryMinor ?? 0 } : {}),
    totalMinor: o.totalMinor,
    currency: o.currency,
    fulfilment: o.fulfilment,
    email: o.contact.email,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  });

  /** Add the ERP's progress to orders already placed there. A backend that cannot answer leaves them as they are. */
  async function withProgress(orders: Order[]): Promise<Order[]> {
    const placed = orders.filter((o) => o.status === 'confirmed').map((o) => o.orderId);
    if (!placed.length || !backend.orderProgress) return orders;
    let found: Record<string, OrderProgress> = {};
    try {
      found = await backend.orderProgress(placed);
    } catch {
      return orders; // progress is extra: the order page still shows the order
    }
    return orders.map((o) => (found[o.orderId] ? { ...o, progress: found[o.orderId] } : o));
  }

  async function closeCartForOrder(o: OrderRecord, status: 'ordered' | 'open') {
    const c = await store.getCart(o.cartId);
    if (!c) return;
    c.status = status;
    c.pendingOrderId = null;
    c.updatedAt = now().toISOString();
    await store.saveCart(c);
    // Paid: the ERP now reserves the stock. Declined/expired: the basket is open again. Either way our hold ends.
    await store.releaseHold(c.id);
  }

  /** Try to place a paid order in the ERP. Safe to repeat: the ERP keys it on orderId. */
  async function placeInErp(o: OrderRecord) {
    try {
      const { erpRef } = await backend.placeOrder({
        orderId: o.orderId,
        number: o.number,
        cartId: o.cartId,
        lines: o.lines.map((l) => ({ uid: l.uid, qty: l.qty, ...(l.displayTitle ? { displayTitle: l.displayTitle } : {}) })),
        quote: { quoteId: o.quoteId, totalMinor: o.totalMinor, currency: o.currency },
        // The day in the shop's calendar, never a UTC time cut to its date (a payment between 00:00 and 05:30 in Sri
        // Lanka is the day before in UTC). Connector PR #135 refuses anything but YYYY-MM-DD.
        payment: { reference: o.paymentReference, transactionId: o.transactionId ?? '', amountMinor: o.totalMinor, paidOn: shopDay(o.paidAt ?? o.createdAt, tz) },
        today: shopDay(o.createdAt, tz),
        shopper: { email: o.contact.email, phone: o.contact.phone, firstName: o.contact.firstName, lastName: o.contact.lastName },
        fulfilment: { optionId: o.fulfilment.id, kind: o.fulfilment.kind },
        shipTo: o.fulfilment.kind === 'delivery' ? o.contact.address ?? null : null,
        billTo: o.contact.billingAddress ?? null,
        note: o.contact.note,
      });
      o.status = 'confirmed';
      o.erpRef = erpRef;
    } catch (err) {
      if (err instanceof PortsError && PERMANENT_REFUSALS.has(err.reason)) {
        // Paid, but the ERP will not take this order (price changed, sold out, refused): a person must sort it out.
        o.status = 'needs_review';
        await staffAlert(o, `paid, but the ERP refused the order (${err.reason})`);
      }
      // Otherwise stay 'paid' (ERP unreachable); the next status check tries again. The money and the order are recorded here.
    }
    o.updatedAt = now().toISOString();
    await store.saveOrder(o);
    if (o.status === 'confirmed' && confirmationDue(o)) await sendConfirmation(o);
  }

  async function staffAlert(o: OrderRecord, why: string) {
    console.warn(`[orders] ${o.number} needs review: ${why}`); // order number only, no shopper details in logs
    if (!opts.staffEmail) return;
    try {
      await opts.mailer.send({ to: opts.staffEmail, subject: `${opts.shopName}: order ${o.number} needs review`, text: `Order ${o.number} (${o.orderId}) needs review: ${why}.` });
    } catch {
      /* logged above */
    }
  }

  /** When an unpaid order gives its basket back: one hold window after the quote's hold ran out (ms). */
  const orderExpiry = (holdExpiresAt: string) => new Date(holdExpiresAt).getTime() + minutes(LIMITS.HOLD_MINUTES);

  /** Bring an order up to date with the gateway/ERP. Call with the order's lock held. */
  async function settle(o: OrderRecord): Promise<OrderRecord> {
    if (o.status === 'awaiting_payment') {
      let state;
      try {
        state = await backend.paymentStatus(o.paymentReference);
      } catch {
        return o; // can't ask right now; it stays as it is
      }
      if (state.status === 'paid' && state.verified) {
        if (state.amountMinor !== o.totalMinor || state.currency !== o.currency) {
          o.status = 'needs_review'; // paid, but not the amount we asked for: staff must look
          await staffAlert(o, 'paid a different amount or currency than quoted');
        } else {
          o.status = 'paid';
          o.paidAt = now().toISOString();
          o.transactionId = state.transactionId;
        }
        o.updatedAt = now().toISOString();
        await store.saveOrder(o);
        await closeCartForOrder(o, 'ordered');
      } else if (state.status === 'declined' && state.verified) {
        o.status = 'declined';
        o.updatedAt = now().toISOString();
        await store.saveOrder(o);
        await closeCartForOrder(o, 'open'); // the shopper can try again
      } else {
        const q = await store.getQuote(o.quoteId);
        // No answer long after the hold ran out: give the basket back. A late "paid" notice is caught below.
        if (q && now().getTime() > orderExpiry(q.holdExpiresAt)) {
          o.status = 'expired';
          o.updatedAt = now().toISOString();
          await store.saveOrder(o);
          await closeCartForOrder(o, 'open');
        }
      }
    } else if ((o.status === 'declined' || o.status === 'expired') && now().getTime() - new Date(o.createdAt).getTime() < LATE_PAYMENT_WINDOW_MS) {
      // Money can still arrive after a decline or time-out (a retried card, a delayed notice). Never lose it silently.
      try {
        const state = await backend.paymentStatus(o.paymentReference);
        if (state.status === 'paid' && state.verified) {
          const was = o.status;
          o.status = 'needs_review';
          o.transactionId = state.transactionId;
          o.paidAt = now().toISOString();
          o.updatedAt = now().toISOString();
          await store.saveOrder(o);
          await staffAlert(o, `payment arrived after the order was ${was}`);
        }
      } catch {
        /* try again on the next check */
      }
    }
    if (o.status === 'paid') await placeInErp(o);
    else if (o.status === 'confirmed' && confirmationDue(o)) await sendConfirmation(o);
    return o;
  }

  /** A confirmed order still owes the shopper its confirmation email, or (guest orders) the account setup email. */
  const confirmationDue = (o: OrderRecord) => !o.confirmationSent || !!o.guestAccount?.setupDue;

  /**
   * Once per confirmed order (call with the order's lock held): put a guest order on an account (DN-16), send the
   * confirmation email, then right after it the account setup email when one is due. Each step is safe to repeat.
   */
  async function sendConfirmation(o: OrderRecord) {
    await attachGuestAccount(o);
    if (!o.confirmationSent) await sendConfirmationEmail(o);
    if (o.confirmationSent && o.guestAccount?.setupDue) await sendGuestSetup(o);
  }

  /** The confirmation email's line about the account a guest order went on. */
  function accountLine(o: OrderRecord): string[] {
    const g = o.guestAccount;
    if (!g || g.status === 'failed' || g.status === 'unconfirmed') return [];
    if (g.status === 'created') return ["We've made an account for you so you can follow this order. We're sending you a separate email to set your password.", ''];
    if (g.setupDue === false && g.passwordless) return [`This order is in your account. To get in, ask for a link with "Forgot password": ${siteOrigin}/account/reset`, ''];
    return [`Sign in to see this order in your account: ${siteOrigin}/account/login`, ''];
  }

  async function sendConfirmationEmail(o: OrderRecord) {
    const text = [
      `Hello ${o.contact.firstName},`,
      '',
      `Thank you. Your order ${o.number} is confirmed.`,
      '',
      ...o.lines.map((l) => `  ${l.qty} x ${l.title}`),
      '',
      `${o.fulfilment.label}.`,
      '',
      `See your order at any time: ${o.orderLink}`,
      '',
      ...accountLine(o),
    ].join('\n').trimEnd();
    try {
      await opts.mailer.send({
        to: o.contact.email,
        subject: `${opts.shopName}: order ${o.number} confirmed`,
        text,
      });
      o.confirmationSent = true;
      await store.saveOrder(o);
    } catch {
      // The order stands; the email is tried again on the next status check.
    }
  }

  // ------------------------------------------------------------------ accounts (password sign-in)

  const customerView = (c: CustomerRecord): Customer => ({
    id: c.id,
    email: c.email,
    firstName: c.firstName,
    lastName: c.lastName,
    ...(c.name !== undefined ? { name: c.name ?? null } : {}),
    ...(c.phone !== undefined ? { phone: c.phone ?? null } : {}),
    emailVerified: !!c.emailVerifiedAt,
  });

  function needPasswordAccounts() {
    if (opts.signIn !== 'password') throw new PortsError('sign_in_disabled', 'This shop does not use password accounts.', 404);
  }

  /** Per-session limit for `action` (register, reset requests): at most `max` an hour. */
  async function rateLimit(s: SessionRecord, action: string, max: number, message: string) {
    const hourAgo = now().getTime() - 60 * 60_000;
    const recent = (s.recent?.[action] ?? []).filter((t) => new Date(t).getTime() > hourAgo);
    if (recent.length >= max) throw new PortsError('too_many_tries', message, 429);
    s.recent = { ...s.recent, [action]: [...recent, now().toISOString()] };
    await store.saveSession(s);
  }

  /** The account an email or mobile (any accepted form) belongs to, or null, with the login in its normal form. */
  async function findByLogin(login: string): Promise<{ key: string; customer: CustomerRecord | null }> {
    const raw = login.trim();
    if (raw.includes('@')) {
      const email = raw.toLowerCase();
      return { key: email, customer: await store.getCustomerByEmail(email) };
    }
    const phone = normalizeMobile(raw, opts.country);
    if (!phone) return { key: raw.toLowerCase().slice(0, 254), customer: null };
    // Mobile sign-in off (DN-15): a mobile matches no account, so it behaves exactly like an unknown login.
    if (!mobileSignIn) return { key: phone, customer: null };
    return { key: phone, customer: await store.getCustomerByPhone(phone) };
  }

  // ------------------------------------------------------------------ email confirmation (DN-15)
  //
  // Sign-up and an email change send a link <siteOrigin>/account/verify?token=... to the address. Like reset links: a
  // random 32-byte token, only its HMAC is stored (store: email_verifications), single use, LIMITS.EMAIL_VERIFY_HOURS.
  // A link confirms only the address it was sent to. At most LIMITS.EMAIL_VERIFY_SENDS_PER_HOUR emails per account.
  // An unconfirmed account can sign in (to see the reminder and resend) but cannot check out ('email_unverified').

  /** Recent confirmation sends of `c` (within the hour). */
  const recentVerifySends = (c: CustomerRecord) => {
    const hourAgo = now().getTime() - 60 * 60_000;
    return (c.verifySentAt ?? []).filter((x) => new Date(x).getTime() > hourAgo);
  };

  /** A link made under the `customers` lock and the email that carries it, sent once the lock is released. */
  type IssuedLink = { link: string; mail: Parameters<Mailer['send']>[0] };

  /**
   * Make a confirmation link for the customer's current email and record the send on `c` (the caller saves `c`, then
   * sends `mail` after releasing the lock, so a slow mail server never holds up other accounts). Returns null when
   * the hourly cap is reached (then nothing is to be sent).
   */
  async function issueVerification(c: CustomerRecord): Promise<IssuedLink | null> {
    const sent = recentVerifySends(c);
    if (sent.length >= LIMITS.EMAIL_VERIFY_SENDS_PER_HOUR) return null;
    const t = now();
    const token = randomBytes(32).toString('base64url');
    await store.saveEmailVerification({
      tokenHash: sign('email-verify', token),
      customerId: c.id,
      email: c.email,
      createdAt: t.toISOString(),
      expiresAt: new Date(t.getTime() + LIMITS.EMAIL_VERIFY_HOURS * 60 * 60_000).toISOString(),
      usedAt: null,
    });
    c.verifySentAt = [...sent, t.toISOString()];
    const link = `${siteOrigin}/account/verify?token=${token}`;
    return { link, mail: {
      to: c.email,
      subject: `Confirm your email for ${opts.shopName}`,
      text: [
        `Hello${c.firstName ? ` ${c.firstName}` : ''},`,
        '',
        `Please confirm this is your email. The link works once, for ${LIMITS.EMAIL_VERIFY_HOURS} hours:`,
        link,
        '',
        'If you did not make an account with us, you can ignore this email.',
      ].join('\n'),
    } };
  }

  // ------------------------------------------------------------------ every guest order gets an account (DN-16)
  //
  // Guest checkout is always on (there is no switch). When a guest order (no customer on it) is confirmed, it goes on
  // an account: the one its email already has (any case), or a new one made from the checkout contact: no password,
  // email not confirmed, no consent yet, createdFrom 'guest-order'. Only that first order sends a setup link
  // <siteOrigin>/account/setup?token=... (DC, 3 Nov: once). Like reset links: 32 random bytes, only an HMAC stored
  // (store: account_setups), single use, LIMITS.ACCOUNT_SETUP_HOURS. Lost or run out: "forgot password" sends a new one.
  // Nothing here can fail or hold up the order: an error is logged (order number and a reason only) and the order stands.
  // Password shops only (an email-code shop's accounts have no password to set).

  const guestAccounts = opts.signIn === 'password';
  const SETUP_FOR = LIMITS.ACCOUNT_SETUP_HOURS % 24 === 0 ? `${LIMITS.ACCOUNT_SETUP_HOURS / 24} days` : `${LIMITS.ACCOUNT_SETUP_HOURS} hours`;
  const errCode = (err: unknown) => (err instanceof PortsError ? err.reason : err instanceof Error ? err.name : 'error');

  /** Make a setup link for a password-less customer (with the `customers` lock held); the caller sends `mail` after it. */
  async function issueSetupLink(c: CustomerRecord, intro: string): Promise<IssuedLink> {
    const t = now();
    const token = randomBytes(32).toString('base64url');
    await store.saveAccountSetup({
      tokenHash: sign('account-setup', token),
      customerId: c.id,
      email: c.email,
      createdAt: t.toISOString(),
      expiresAt: new Date(t.getTime() + LIMITS.ACCOUNT_SETUP_HOURS * 60 * 60_000).toISOString(),
      usedAt: null,
    });
    const link = `${siteOrigin}/account/setup?token=${token}`;
    return { link, mail: {
      to: c.email,
      subject: `Set your password for ${opts.shopName}`,
      text: [
        `Hello${c.firstName ? ` ${c.firstName}` : ''},`,
        '',
        intro,
        `Set your password (the link works once, for ${SETUP_FOR}):`,
        link,
        '',
        'If you did not order from us, you can ignore this email.',
      ].join('\n'),
    } };
  }

  /** Make a reset link for a password account (with the `customers` lock held); the caller sends `mail` after it. */
  async function issueResetLink(c: CustomerRecord, intro: string | null): Promise<IssuedLink> {
    const t = now();
    const token = randomBytes(32).toString('base64url');
    await store.savePasswordReset({
      tokenHash: sign('password-reset', token),
      customerId: c.id,
      email: c.email,
      createdAt: t.toISOString(),
      expiresAt: new Date(t.getTime() + minutes(LIMITS.PASSWORD_RESET_MINUTES)).toISOString(),
      usedAt: null,
    });
    const link = `${siteOrigin}/account/reset?token=${token}`;
    return { link, mail: {
      to: c.email,
      subject: `Reset your ${opts.shopName} password`,
      text: [
        `Hello${c.firstName ? ` ${c.firstName}` : ''},`,
        '',
        ...(intro ? [intro, ''] : []),
        `Use this link to set a new password. It works once, for ${LIMITS.PASSWORD_RESET_MINUTES} minutes:`,
        link,
        '',
        'If you did not ask for it, you can ignore this email. Your password stays the same.',
      ].join('\n'),
    } };
  }

  /**
   * Email an account a way in: a setup link when it has no password yet (DN-16), else a reset link. At most
   * RESET_EMAILS_PER_HOUR an hour per account, quietly (never flood an inbox). The link, or null when nothing was sent.
   * The link is saved under the `customers` lock; the mail goes after it.
   */
  async function emailWayIn(customerId: string, intro: { setup: string; reset: string | null }): Promise<string | null> {
    const issued = await store.withLock('customers', async () => {
      const c = await store.getCustomer(customerId);
      if (!c) return null;
      const hourAgo = now().getTime() - 60 * 60_000;
      const sent = (c.resetSentAt ?? []).filter((x) => new Date(x).getTime() > hourAgo);
      if (sent.length >= RESET_EMAILS_PER_HOUR) return null;
      const made = c.password ? await issueResetLink(c, intro.reset) : await issueSetupLink(c, intro.setup);
      c.resetSentAt = [...sent, now().toISOString()];
      await store.saveCustomer(c);
      return made;
    });
    if (!issued) return null;
    await opts.mailer.send(issued.mail);
    return issued.link;
  }

  /**
   * Link emails per IP address (when the site passes `ctx.ip`): at most LIMITS.LINK_EMAILS_PER_IP_PER_HOUR an hour.
   * Kept in the store (any server), counted in a window that starts with the first request.
   */
  /**
   * "You already have an account" for a sign-up with a taken email (DC, 4 Nov). No link of any kind: the shopper signs
   * in, or uses "Forgot password". Counted on the same per-account cap as the link emails, so sign-up cannot flood an
   * inbox. Sent after the lock.
   */
  async function accountExistsEmail(customerId: string): Promise<void> {
    const c = await store.withLock('customers', async () => {
      const found = await store.getCustomer(customerId);
      if (!found) return null;
      const hourAgo = now().getTime() - 60 * 60_000;
      const sent = (found.resetSentAt ?? []).filter((x) => new Date(x).getTime() > hourAgo);
      if (sent.length >= RESET_EMAILS_PER_HOUR) return null;
      found.resetSentAt = [...sent, now().toISOString()];
      await store.saveCustomer(found);
      return found;
    });
    if (!c) return;
    await opts.mailer.send({
      to: c.email,
      subject: `You already have an account at ${opts.shopName}`,
      text: [
        `Hello${c.firstName ? ` ${c.firstName}` : ''},`,
        '',
        'Someone (hopefully you) tried to sign up with this email. You already have an account with us.',
        '',
        `Sign in: ${siteOrigin}/account/login`,
        `Forgot your password, or never set one? Ask for a link here: ${siteOrigin}/account/reset`,
        '',
        'If this was not you, you can ignore this email. Nothing has changed on your account.',
      ].join('\n'),
    });
  }

  async function ipLimit(ctx: ShopperContext) {
    if (!ctx.ip) return;
    const key = `link-emails-ip:${ctx.ip.slice(0, 64)}`;
    await store.withLock(key, async () => {
      const t = now();
      const a = await store.getLoginAttempts(key);
      const open = a?.lockedUntil && new Date(a.lockedUntil) > t;
      const rec = open ? a! : { key, failures: 0, lockedUntil: new Date(t.getTime() + 60 * 60_000).toISOString() };
      if (rec.failures >= LIMITS.LINK_EMAILS_PER_IP_PER_HOUR) {
        throw new PortsError('too_many_tries', 'Too many emails asked for from this network. Try again in an hour.', 429);
      }
      await store.saveLoginAttempts({ ...rec, failures: rec.failures + 1 });
    });
  }

  /**
   * Whether a signed-in account may list and open the orders on it: not a password account whose email is unconfirmed
   * (it may hold an email it doesn't own). Email-code accounts proved their email by signing in.
   */
  async function mayReadOrders(customerId: string) {
    const c = await store.getCustomer(customerId);
    return !!c && !(c.password && !c.emailVerifiedAt);
  }

  /** Queue the ERP customer sync and try it in the background (never waits). */
  async function queueCustomerSync(customerId: string) {
    if (!backend.upsertCustomer) return;
    await updateSync(customerId, (r) => {
      r.revision += 1;
      r.editedAt = now().toISOString();
      r.dueAt = now().toISOString();
    });
    kickCustomerSync();
  }

  /** Put a confirmed guest order on an account, once (o.guestAccount is set either way). Never throws for the account. */
  async function attachGuestAccount(o: OrderRecord) {
    if (!guestAccounts || o.customerId || o.guestAccount) return;
    try {
      const email = o.contact.email.trim().toLowerCase();
      const result = await store.withLock('customers', async (): Promise<NonNullable<OrderRecord['guestAccount']>> => {
        const existing = await store.getCustomerByEmail(email);
        // Only an account the email's owner controls: a confirmed one, or one with no password (made by an earlier guest
        // order; its setup link goes to this email). Anyone can sign up with an email they don't own and never confirm
        // it; such an account must not see this order, so the order stays a guest order.
        if (existing && existing.password && !existing.emailVerifiedAt) return { status: 'unconfirmed' };
        if (existing) return { status: 'linked', customerId: existing.id, setupDue: false, passwordless: !existing.password };
        const phone = normalizeMobile(o.contact.phone, opts.country);
        // One account per mobile: when this mobile is already on another account, the new account has no mobile (the
        // order keeps the mobile it was placed with). The shopper can add one later on the profile page.
        const phoneTaken = !!phone && !!(await store.getCustomerByPhone(phone));
        const firstName = o.contact.firstName.replace(/\s+/g, ' ');
        const lastName = o.contact.lastName.replace(/\s+/g, ' ');
        const c: CustomerRecord = {
          id: randomUUID(), email, firstName, lastName, name: `${firstName} ${lastName}`, phone: phoneTaken ? null : phone,
          password: null, createdAt: now().toISOString(), consent: null, emailVerifiedAt: null, createdFrom: 'guest-order',
        };
        await store.saveCustomer(c);
        return { status: 'created', customerId: c.id, setupDue: true };
      });
      o.guestAccount = result;
      if (result.customerId) o.customerId = result.customerId;
      // A new ERP Customer, sent as an account (the shopper's change never waits on the ERP).
      if (result.status === 'created') await queueCustomerSync(result.customerId!).catch(() => {});
    } catch (err) {
      console.warn(`[orders] ${o.number}: could not put the guest order on an account (${errCode(err)}); the order stands`);
      o.guestAccount = { status: 'failed' };
    }
    o.updatedAt = now().toISOString();
    await store.saveOrder(o);
  }

  /**
   * The one setup email a new guest account gets, right after its first order's confirmation. Tried again on a later
   * check if the mail fails. Nothing when the account got a password meanwhile.
   */
  async function sendGuestSetup(o: OrderRecord) {
    const g = o.guestAccount!;
    try {
      const issued = await store.withLock('customers', async () => {
        const c = await store.getCustomer(g.customerId!);
        return c && !c.password ? issueSetupLink(c, `We've made an account for you so you can follow this order (${o.number}).`) : null;
      });
      if (issued) await opts.mailer.send(issued.mail); // after the lock
    } catch (err) {
      console.warn(`[orders] ${o.number}: account setup email not sent (${errCode(err)}); tried again on the next check`);
      return;
    }
    o.guestAccount = { ...g, setupDue: false };
    await store.saveOrder(o);
  }

  // One message for an unknown login and a wrong password, so nobody can find out who has an account.
  const loginInvalid = () => new PortsError('login_invalid', mobileSignIn ? 'That mobile number, email or password is not right.' : 'That email or password is not right.', 401);
  const locked = () => new PortsError('too_many_tries', `Too many tries. Wait ${LIMITS.PASSWORD_LOCK_MINUTES} minutes, or reset your password.`, 429);

  /** A wrong current password on the profile or change-password form (counts toward the same lock as sign-in). */
  const wrongCurrent = () => new PortsError('login_invalid', 'That password is not right.', 401, 'currentPassword');

  /**
   * Check a password against `hash`, counting wrong tries on `attemptKey` (5 in a row lock for 15 minutes).
   * Call with the `login:<attemptKey>` lock held. Throws `wrong()` or the lock error.
   */
  async function passwordGate(attemptKey: string, hash: PasswordHash | null | undefined, password: string, wrong: () => PortsError) {
    const t = now();
    const att = (await store.getLoginAttempts(attemptKey)) ?? { key: attemptKey, failures: 0, lockedUntil: null };
    if (att.lockedUntil && new Date(att.lockedUntil) > t) throw locked();
    if (att.lockedUntil) Object.assign(att, { failures: 0, lockedUntil: null }); // the lock ran out: count afresh
    let ok = false;
    if (hash) ok = await checkPassword(password, hash);
    else await checkPassword(password, await (dummyHash ??= hashPassword(randomUUID()))); // same time either way
    if (!ok) {
      att.failures += 1;
      if (att.failures >= LIMITS.PASSWORD_TRIES) {
        att.failures = 0;
        att.lockedUntil = new Date(t.getTime() + minutes(LIMITS.PASSWORD_LOCK_MINUTES)).toISOString();
      }
      await store.saveLoginAttempts(att);
      throw wrong();
    }
    if (att.failures) await store.saveLoginAttempts({ key: attemptKey, failures: 0, lockedUntil: null });
  }

  /** The signed-in customer's current password, with the same lock-out as sign-in. */
  async function checkCurrentPassword(c: CustomerRecord, password: string) {
    const attemptKey = `customer:${c.id}`;
    await store.withLock(`login:${attemptKey}`, () => passwordGate(attemptKey, c.password, password, wrongCurrent));
  }

  async function signInWithPassword(s: SessionRecord, login: string, password: string): Promise<SignInResult> {
    const { key, customer } = await findByLogin(login);
    // Wrong tries count per account, or per typed login when no account matches (so the two behave the same).
    const attemptKey = customer ? `customer:${customer.id}` : `login:${key}`;
    const result = await store.withLock(`login:${attemptKey}`, async () => {
      await passwordGate(attemptKey, customer?.password, password, loginInvalid);
      s.customerId = customer!.id;
      await store.saveSession(s);
      return { status: 'signed_in' as const, customer: customerView(customer!) };
    });
    kickCustomerSync();
    return result;
  }

  /**
   * Checkout rules. Everyone gives a billing address on the checkout contact (DC, 4 Nov: physical goods need an
   * address). A signed-in customer also needs a confirmed email and a default billing and a default shipping address on
   * the account (DN-15).
   */
  async function checkoutAllowed(s: SessionRecord) {
    const c = s.customerId ? await store.getCustomer(s.customerId) : null;
    if (!c) {
      if (!s.contact?.billingAddress) throw new PortsError('address_missing', 'Please add a billing address.', 409, 'billing');
      return;
    }
    if (!c.emailVerifiedAt) {
      throw new PortsError('email_unverified', 'Please confirm your email first: open the link we sent you, or ask for a new one.', 403);
    }
    const list = await store.listAddresses(c.id);
    if (!list.some(isBilling)) throw new PortsError('address_missing', 'Please add a billing address.', 409, 'billing');
    if (!list.some((a) => a.isDefault)) throw new PortsError('address_missing', 'Please add a shipping address.', 409, 'shipping');
    if (!s.contact?.billingAddress) throw new PortsError('address_missing', 'Please add a billing address.', 409, 'billing');
  }

  /** The signed-in customer, or 'forbidden'. */
  async function signedIn(ctx: ShopperContext): Promise<{ s: SessionRecord; customer: CustomerRecord }> {
    const s = await session(ctx);
    const customer = s.customerId ? await store.getCustomer(s.customerId) : null;
    if (!customer) throw new PortsError('forbidden', 'Please sign in first.', 401);
    return { s, customer };
  }

  // ------------------------------------------------------------------ saved addresses

  /** The default billing flag; records kept before billing existed follow the (shipping) default. */
  const isBilling = (a: AddressRecord) => a.defaultBilling ?? a.isDefault;
  const addressView = (a: AddressRecord): Address => ({
    id: a.id, label: a.label ?? null, name: a.name, line1: a.line1, line2: a.line2, city: a.city, district: a.district, phone: a.phone,
    isDefault: a.isDefault, defaultShipping: a.isDefault, defaultBilling: isBilling(a),
  });
  /** The default shipping first, then the default billing, then oldest first. */
  const byDefault = (list: AddressRecord[]) =>
    [...list].sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || Number(isBilling(b)) - Number(isBilling(a)) || a.createdAt.localeCompare(b.createdAt));
  const addressNotFound = () => new PortsError('not_found', 'That address is not on your account.', 404);

  /** A customer's address by id, or not_found (also when it is someone else's). */
  function ownAddress(list: AddressRecord[], id: unknown): AddressRecord {
    const found = typeof id === 'string' ? list.find((a) => a.id === id) : undefined;
    if (!found) throw addressNotFound();
    return found;
  }

  // ------------------------------------------------------------------ customer sync to the ERP (an outbox)
  //
  // The customer record belongs to the ERP side (ERP Customer + Addresses). Every profile or address change is saved
  // here first, then the customer's sync row (store: customer_sync) gets a new revision and the change is sent at
  // once. If the ERP fails, the row stays due with a growing wait and is sent by a later account action or by
  // flushCustomerSync. What is sent is the customer's current profile and full address book, never a password hash,
  // lock-out, reset token or session, so a late retry can never send stale data.

  const syncWaitMs = opts.syncWaitMs ?? 1500;
  let flushing: Promise<unknown> | null = null;
  /** The settlePending run in progress (a second call while one runs gets the same run). */
  let settling: Promise<{ checked: number }> | null = null;

  const blankSync = (customerId: string): CustomerSyncRecord => ({ customerId, revision: 0, sentRevision: 0, dueAt: null, attempts: 0, lastError: null, lastSentAt: null });

  async function updateSync(customerId: string, change: (r: CustomerSyncRecord) => void) {
    await store.withLock(`customer-sync:${customerId}`, async () => {
      const r = (await store.getCustomerSync(customerId)) ?? blankSync(customerId);
      change(r);
      await store.saveCustomerSync(r);
    });
  }

  /** What the ERP gets: profile and addresses only, built from the current records at send time. */
  async function customerPayload(c: CustomerRecord, revision: number, editedAt: string | null): Promise<CustomerUpsert> {
    return {
      customerId: c.id,
      revision,
      editedAt,
      name: c.name ?? ([c.firstName, c.lastName].filter(Boolean).join(' ') || c.email),
      email: c.email,
      phone: c.phone ?? '',
      emailVerified: !!c.emailVerifiedAt,
      addresses: byDefault(await store.listAddresses(c.id)).map(addressView),
    };
  }

  /** Send one customer's pending change. true: delivered; false: failed (queued again); null: nothing to send. */
  async function pushCustomer(customerId: string): Promise<boolean | null> {
    if (!backend.upsertCustomer) return null;
    const r = await store.getCustomerSync(customerId);
    if (!r || r.sentRevision >= r.revision) return null;
    const c = await store.getCustomer(customerId);
    if (!c) {
      await updateSync(customerId, (x) => Object.assign(x, { sentRevision: x.revision, dueAt: null })); // no such customer
      return null;
    }
    const revision = r.revision;
    try {
      const { erpRef } = await backend.upsertCustomer(await customerPayload(c, revision, r.editedAt ?? null));
      await updateSync(customerId, (x) => {
        x.sentRevision = Math.max(x.sentRevision, revision);
        Object.assign(x, { attempts: 0, lastError: null, lastSentAt: now().toISOString() });
        x.dueAt = x.sentRevision >= x.revision ? null : now().toISOString(); // changed again while sending: send that too
      });
      if (erpRef && erpRef !== c.erpRef) {
        await store.withLock('customers', async () => {
          const fresh = await store.getCustomer(customerId);
          if (fresh && fresh.erpRef !== erpRef) await store.saveCustomer({ ...fresh, erpRef });
        });
      }
      return true;
    } catch (err) {
      const reason = err instanceof PortsError ? err.reason : 'erp_unreachable';
      let tries = 0;
      await updateSync(customerId, (x) => {
        if (x.sentRevision >= x.revision) return; // a newer send already got through
        x.attempts += 1;
        tries = x.attempts;
        x.lastError = reason;
        x.dueAt = new Date(now().getTime() + Math.min(SYNC_RETRY_FIRST_MS * 2 ** (x.attempts - 1), SYNC_RETRY_MAX_MS)).toISOString();
      });
      console.warn(`[customers] ERP customer sync failed (${reason}); queued, try ${tries}`); // no shopper details in logs
      return false;
    }
  }

  /** Send queued changes that are due, soonest first. */
  async function flushDue(limit: number) {
    let delivered = 0;
    let failed = 0;
    for (const r of await store.dueCustomerSyncs(now(), limit)) {
      const ok = await pushCustomer(r.customerId);
      if (ok === true) delivered++;
      else if (ok === false) failed++;
    }
    return { attempted: delivered + failed, delivered, failed };
  }

  /** On an account action: send a few due changes in the background (one run at a time). Never throws. */
  function kickCustomerSync() {
    if (!backend.upsertCustomer || flushing) return;
    // Started outside any lock we are in: the lock's database connection is given back while this still runs.
    flushing = store.runOutsideLock(() => flushDue(5))
      .catch(() => {})
      .finally(() => {
        flushing = null;
      });
  }

  /**
   * A customer's profile or addresses changed (already saved): queue the sync, then try it now. Waits at most
   * syncWaitMs for the ERP; the shopper's change stands whatever the ERP does.
   */
  async function customerChanged(customerId: string) {
    if (!backend.upsertCustomer) return;
    await updateSync(customerId, (r) => {
      r.revision += 1;
      r.editedAt = now().toISOString();
      r.dueAt = now().toISOString();
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, syncWaitMs);
      timer.unref?.();
    });
    await Promise.race([pushCustomer(customerId).catch(() => null), waited]);
    clearTimeout(timer);
    kickCustomerSync();
  }

  // ------------------------------------------------------------------ the contract

  const ports: Ports = {
    adapter: opts.adapter,

    async getProducts(q = {}) {
      const cat = await catalogue();
      let list = cat.products;
      if (q.collection) list = list.filter((p) => p.collections.includes(q.collection!));
      if (q.limit) list = list.slice(0, q.limit);
      return list.map(publicProduct);
    },

    async getProduct(handle) {
      const p = (await catalogue()).products.find((x) => x.handle === handle);
      return p ? publicProduct(p) : null;
    },

    async getCollections() {
      return (await catalogue()).collections;
    },

    async getCollection(handle) {
      return (await catalogue()).collections.find((c) => c.handle === handle) ?? null;
    },

    async browse(query) {
      const cat = await catalogue();
      let base = cat.products;
      if (query.collection) base = base.filter((p) => p.collections.includes(query.collection!));
      if (query.q?.trim()) base = base.filter((p) => matchesSearch(p, query.q!, query.alsoNames?.[p.uid]));
      const found = sortProducts(applyFilters(base, query), query.sort);
      const products = (query.limit ? found.slice(0, query.limit) : found).map(publicProduct);
      return { products, total: found.length, facets: facetsOf(base) };
    },

    async getDeals() {
      return activeDeals((await catalogue()).deals, today());
    },

    async getCart(ctx) {
      const s = await session(ctx);
      return viewCart(await openCart(s));
    },

    async addToCart(ctx, input) {
      const { handle, qty, variant } = parseInput(addToCartSchema, input);
      const { c } = await editableCart(ctx);
      const p = (await catalogue()).products.find((x) => x.handle === handle);
      if (!p) throw new PortsError('not_found', 'That product is not in the shop.', 404);
      // Messages name the product as shoppers know it (a CMS title when there is one), never only the ERP's name.
      const name = (await opts.displayNames?.().catch(() => null))?.get(p.uid) ?? p.title;
      let uid = p.uid;
      if (p.variants?.length) {
        if (!variant) throw new PortsError('invalid_input', `Please choose the options for ${name}.`, 422);
        const v = p.variants.find((x) => x.uid === variant);
        if (!v) throw new PortsError('not_found', 'That option is not sold any more.', 404);
        if (!v.purchasable || v.availability === 'out') throw new PortsError('not_purchasable', `That option of ${name} is sold out.`, 409);
        uid = v.uid;
      } else if (variant) {
        throw new PortsError('invalid_input', `${name} has no options to choose.`, 422);
      }
      if (!p.purchasable || p.availability === 'out') throw new PortsError('not_purchasable', `${name} can't be bought right now.`, 409);
      const line = c.lines.find((l) => l.uid === uid);
      if (line) {
        line.qty = Math.min(line.qty + qty, LIMITS.MAX_QTY_PER_LINE);
      } else {
        if (c.lines.length >= LIMITS.MAX_LINES) throw new PortsError('cart_full', `A basket can hold ${LIMITS.MAX_LINES} different products.`, 409);
        c.lines.push({ lineId: randomUUID(), uid, qty });
      }
      await saveCart(c);
      return viewCart(c);
    },

    async updateCart(ctx, input) {
      const { lineId, qty } = parseInput(updateCartSchema, input);
      const { c } = await editableCart(ctx);
      const line = c.lines.find((l) => l.lineId === lineId);
      if (!line) throw new PortsError('not_found', 'That line is not in the basket.', 404);
      if (qty === 0) c.lines = c.lines.filter((l) => l.lineId !== lineId);
      else line.qty = qty;
      await saveCart(c);
      return viewCart(c);
    },

    async removeFromCart(ctx, lineId) {
      return ports.updateCart(ctx, { lineId, qty: 0 });
    },

    async getDeliveryOptions(ctx) {
      await session(ctx);
      return deliveryOptions();
    },

    async getContact(ctx) {
      return (await session(ctx)).contact;
    },

    async setContact(ctx, input) {
      const contact: Contact = parseInput(contactSchema, input);
      const s = await session(ctx);
      s.contact = contact;
      await store.saveSession(s);
      return contact;
    },

    async setFulfilment(ctx, input) {
      const { optionId } = parseInput(fulfilmentSchema, input);
      const s = await session(ctx);
      const option = (await deliveryOptions()).find((o) => o.id === optionId);
      if (!option) throw new PortsError('invalid_input', 'That delivery choice is not offered.', 422);
      s.fulfilmentId = option.id;
      await store.saveSession(s);
      return option;
    },

    async quoteCheckout(ctx) {
      const { s, c } = await editableCart(ctx);
      // A product the ERP no longer lists is already hidden from the basket (viewCart): take it out for good, so the
      // quote is what the shopper sees instead of a refusal they cannot fix.
      const listed = sellables((await catalogue()).products);
      const kept = c.lines.filter((l) => listed.has(l.uid));
      if (kept.length !== c.lines.length) {
        c.lines = kept;
        await saveCart(c);
      }
      if (!c.lines.length) throw new PortsError('cart_empty', 'The basket is empty.', 409);
      if (!s.contact) throw new PortsError('contact_missing', 'Please fill in your contact details.', 409);
      const fulfilment = (await deliveryOptions()).find((o) => o.id === s.fulfilmentId);
      if (!fulfilment) throw new PortsError('fulfilment_missing', 'Please choose delivery or pickup.', 409);
      // Pickup needs no delivery address (DC, 4 Nov). startPayment checks the quote's contact and choice are unchanged.
      if (fulfilment.kind === 'delivery' && !s.contact.address) throw new PortsError('address_missing', 'Please add a shipping address.', 409, 'shipping');
      await checkoutAllowed(s);

      // Stock: what is sellable minus what other baskets are holding right now. Checked and held under one lock,
      // so two baskets (even on two servers) can never both get the last items.
      const byUid = sellables((await catalogue()).products);
      const shown = (await opts.displayNames?.().catch(() => null)) ?? new Map<string, string>();
      const nameOf = (uid: string) => {
        const s = byUid.get(uid);
        return s ? [shown.get(s.product.uid) ?? s.product.title, optionsLabel(s)].filter(Boolean).join(', ') : uid;
      };
      const t = now();
      const holdExpiresAt = new Date(t.getTime() + minutes(LIMITS.HOLD_MINUTES)).toISOString();
      await store.withLock('stock-holds', async () => {
        const held = new Map<string, number>();
        for (const h of await store.activeHolds(now())) {
          if (h.cartId === c.id) continue;
          for (const l of h.lines) held.set(l.uid, (held.get(l.uid) ?? 0) + l.qty);
        }
        for (const l of c.lines) {
          const p = byUid.get(l.uid);
          if (!p || !p.purchasable || !p.product.purchasable) throw new PortsError('not_purchasable', 'A product in the basket is no longer sold.', 409);
          const available = p.sellableQty - (held.get(l.uid) ?? 0);
          if (available < l.qty) {
            throw new PortsError('out_of_stock', available > 0 ? `Only ${available} of ${nameOf(l.uid)} left.` : `${nameOf(l.uid)} is out of stock.`, 409);
          }
        }
        await store.saveHold({ cartId: c.id, lines: c.lines.map((l) => ({ uid: l.uid, qty: l.qty })), expiresAt: holdExpiresAt });
      });

      let priced;
      try {
        priced = await backend.quoteCart({ cartId: c.id, lines: c.lines.map((l) => ({ uid: l.uid, qty: l.qty })), fulfilment, currency: opts.currency, today: today() });
      } catch (err) {
        await store.releaseHold(c.id);
        throw unreachable(err);
      }
      if (priced.currency !== opts.currency) {
        await store.releaseHold(c.id);
        throw new PortsError('erp_refused', 'The shop priced this basket in another currency.', 502);
      }

      const quote: Quote = {
        quoteId: randomUUID(),
        cartId: c.id,
        lines: priced.lines.map((l) => {
          const s = byUid.get(l.uid);
          const displayTitle = shown.get(s?.product.uid ?? '');
          const compareAtMinor = s?.compareAtMinor && s.compareAtMinor * l.qty > l.lineMinor ? s.compareAtMinor : null;
          return { uid: l.uid, qty: l.qty, ...(compareAtMinor ? { compareAtMinor } : {}), lineMinor: l.lineMinor, title: nameOf(l.uid), ...(displayTitle ? { displayTitle } : {}) };
        }),
        subtotalMinor: priced.subtotalMinor,
        deliveryMinor: priced.deliveryMinor,
        discountMinor: priced.discountMinor,
        taxMinor: priced.taxMinor,
        totalMinor: priced.totalMinor,
        currency: priced.currency,
        fulfilment,
        expiresAt: new Date(t.getTime() + minutes(LIMITS.QUOTE_MINUTES)).toISOString(),
        holdExpiresAt,
      };
      await store.saveQuote({ ...quote, cartRevision: c.revision, contact: s.contact });
      return quote;
    },

    async startPayment(ctx, input): Promise<StartedPayment> {
      const { quoteId, returnUrl } = parseInput(startPaymentSchema, input);
      if (new URL(returnUrl).origin !== siteOrigin) throw new PortsError('invalid_input', 'The return address must be on this site.', 422);
      const { s, c } = await editableCart(ctx);
      const q = await store.getQuote(quoteId);
      if (!q || q.cartId !== c.id) throw new PortsError('not_found', 'That price check is not for this basket.', 404);
      const t = now();
      if (new Date(q.expiresAt) <= t || new Date(q.holdExpiresAt) <= t) {
        throw new PortsError('quote_expired', 'The price check has run out. Please review your order again.', 409);
      }
      if (q.cartRevision !== c.revision) throw new PortsError('quote_mismatch', 'The basket changed after the price check. Please review it again.', 409);
      await checkoutAllowed(s);
      if (JSON.stringify(q.contact) !== JSON.stringify(s.contact) || q.fulfilment.id !== s.fulfilmentId) {
        throw new PortsError('quote_mismatch', 'Your details changed after the price check. Please review your order again.', 409);
      }

      // Two clicks on Pay (or two tabs) must not make two orders: flip the basket to "being paid" under a lock first.
      const flipped = await store.withLock(`cart:${c.id}`, async () => {
        const fresh = await store.getCart(c.id);
        if (!fresh || fresh.status !== 'open' || fresh.revision !== c.revision) return null;
        fresh.status = 'checking_out';
        fresh.pendingOrderId = null;
        fresh.updatedAt = now().toISOString(); // openCart reopens it if no order follows (STUCK_CHECKOUT_MS)
        await store.saveCart(fresh);
        return fresh;
      });
      if (!flipped) throw new PortsError('cart_closed', 'This basket is already being paid for.', 409);
      // The stock stays held until the order would expire (settle), not only until the quote's hold runs out.
      const hold = { cartId: c.id, lines: c.lines.map((l) => ({ uid: l.uid, qty: l.qty })) };
      await store.saveHold({ ...hold, expiresAt: new Date(orderExpiry(q.holdExpiresAt)).toISOString() });

      const order: OrderRecord = {
        orderId: uuidv7(),
        number: `${opts.orderPrefix}-${await store.nextOrderSeq()}`,
        sessionId: s.id,
        customerId: s.customerId,
        cartId: c.id,
        quoteId: q.quoteId,
        status: 'awaiting_payment',
        lines: q.lines,
        subtotalMinor: q.subtotalMinor,
        discountMinor: q.discountMinor,
        deliveryMinor: q.deliveryMinor,
        totalMinor: q.totalMinor,
        currency: q.currency,
        fulfilment: q.fulfilment,
        contact: q.contact,
        paymentReference: randomUUID().replace(/-/g, '').slice(0, 20),
        transactionId: null,
        paidAt: null,
        erpRef: null,
        orderLink: '',
        confirmationSent: false,
        createdAt: t.toISOString(),
        updatedAt: t.toISOString(),
      };

      let payment;
      try {
        payment = await backend.initiatePayment({
          reference: order.paymentReference,
          amountMinor: order.totalMinor,
          currency: order.currency,
          customer: { firstName: q.contact.firstName, lastName: q.contact.lastName, email: q.contact.email, phone: q.contact.phone },
          billing: (({ line1, city, postcode }) => ({ street: line1, city, postcode, country: opts.country }))(q.contact.billingAddress ?? q.contact.address),
          returnUrl: `${returnUrl}${returnUrl.includes('?') ? '&' : '?'}order=${order.orderId}`,
          description: `${opts.shopName} order ${order.number}`,
          expiresAt: new Date(orderExpiry(q.holdExpiresAt)).toISOString(),
        });
      } catch (err) {
        flipped.status = 'open'; // the gateway did not start: give the basket back
        await store.saveCart(flipped);
        await store.saveHold({ ...hold, expiresAt: q.holdExpiresAt });
        throw unreachable(err);
      }

      const accessToken = sign('order', order.orderId);
      order.orderLink = `${siteOrigin}/orders/${order.orderId}?t=${accessToken}`;
      await store.saveOrder(order);
      flipped.pendingOrderId = order.orderId;
      await store.saveCart(flipped);
      return { order: orderView(order), accessToken, payment };
    },

    async getOrderStatus(orderId, access) {
      const o = await store.getOrder(orderId);
      const tokenOk = !!o && !!access.accessToken && sameSecret(access.accessToken, sign('order', orderId));
      const sessionOk = !!o && !!access.ctx?.sessionId && access.ctx.sessionId === o.sessionId;
      // A signed-in customer can open their own orders from any browser they are signed in on.
      const viewer = !tokenOk && !sessionOk && o?.customerId && access.ctx?.sessionId ? await store.getSession(access.ctx.sessionId) : null;
      const ownerOk = !!viewer?.customerId && viewer.customerId === o!.customerId && (await mayReadOrders(viewer.customerId));
      if (!o || !(tokenOk || sessionOk || ownerOk)) throw new PortsError('not_found', 'Order not found.', 404);

      // One check at a time per order, so two open pages never place it twice or send two emails.
      const settled = await store.withLock(`order:${orderId}`, async () => settle((await store.getOrder(orderId))!));
      const view = orderView(settled);
      // DN-16: the order went on an account that still has no password (the page says "check your email").
      const g = settled.guestAccount;
      if (g?.status === 'created' && g.customerId && !(await store.getCustomer(g.customerId))?.password) view.accountSetupPending = true;
      return (await withProgress([view]))[0];
    },

    async signIn(ctx, input): Promise<SignInResult> {
      if (opts.signIn === 'none') throw new PortsError('sign_in_disabled', 'This shop uses guest checkout only.', 404);
      const parsed = parseInput(signInSchema, input);
      if (parsed.method !== opts.signIn) throw new PortsError('sign_in_disabled', 'This shop signs in another way.', 404);
      const s = await session(ctx);
      if (parsed.method === 'password') return signInWithPassword(s, parsed.login, parsed.password);
      const { email: rawEmail, code } = parsed;
      const email = rawEmail.trim().toLowerCase();

      if (!code) {
        const hourAgo = now().getTime() - 60 * 60_000;
        const recent = ((await store.getSignInCode(email))?.sentAt ?? []).filter((t) => new Date(t).getTime() > hourAgo);
        if (recent.length >= SIGN_IN_CODES_PER_HOUR) throw new PortsError('too_many_tries', 'Too many codes asked for. Try again in an hour.', 429);
        const fresh = String(randomInt(0, 1_000_000)).padStart(6, '0');
        await store.saveSignInCode({
          email,
          codeHash: sign('sign-in', `${email}:${fresh}`),
          expiresAt: new Date(now().getTime() + minutes(LIMITS.SIGN_IN_CODE_MINUTES)).toISOString(),
          triesLeft: LIMITS.SIGN_IN_CODE_TRIES,
          sentAt: [...recent, now().toISOString()],
        });
        await opts.mailer.send({
          to: email,
          subject: `Your ${opts.shopName} sign-in code`,
          text: `Your sign-in code is ${fresh}. It works for ${LIMITS.SIGN_IN_CODE_MINUTES} minutes. If you did not ask for it, you can ignore this email.`,
        });
        return { status: 'code_sent', email, ...(opts.exposeDevCodes ? { devCode: fresh } : {}) };
      }

      const rec = await store.getSignInCode(email);
      if (!rec || new Date(rec.expiresAt) <= now()) throw new PortsError('code_invalid', 'That code has run out. Ask for a new one.', 401);
      if (rec.triesLeft <= 0) throw new PortsError('too_many_tries', 'Too many tries. Ask for a new code.', 429);
      if (!sameSecret(rec.codeHash, sign('sign-in', `${email}:${code}`))) {
        rec.triesLeft -= 1;
        await store.saveSignInCode(rec);
        throw new PortsError('code_invalid', 'That code is not right.', 401);
      }
      await store.saveSignInCode({ ...rec, codeHash: '', triesLeft: 0, expiresAt: now().toISOString() }); // used up, keeps the rate-limit history
      let customer = await store.getCustomerByEmail(email);
      const isNew = !customer;
      if (!customer) {
        // The emailed code proves the address, so the email is confirmed.
        customer = { id: randomUUID(), email, firstName: null, lastName: null, createdAt: now().toISOString(), emailVerifiedAt: now().toISOString() };
        await store.saveCustomer(customer);
      } else if (!customer.emailVerifiedAt) {
        const id = customer.id;
        customer = await store.withLock('customers', async () => {
          const fresh = (await store.getCustomer(id))!;
          if (fresh.email === email && !fresh.emailVerifiedAt) {
            fresh.emailVerifiedAt = now().toISOString();
            await store.saveCustomer(fresh);
          }
          return fresh;
        });
      }
      s.customerId = customer.id;
      await store.saveSession(s);
      if (isNew) await customerChanged(customer.id);
      else kickCustomerSync();
      return { status: 'signed_in', customer: customerView(customer) };
    },

    async signOut(ctx) {
      const s = await session(ctx);
      // The checkout details go too, so the next person on this browser never sees them.
      Object.assign(s, { customerId: null, contact: null, fulfilmentId: null });
      await store.saveSession(s);
    },

    async getMyOrders(ctx, q = {}) {
      const s = await session(ctx);
      if (!s.customerId || !(await mayReadOrders(s.customerId))) return [];
      const limit = Math.min(Math.max(q.limit ?? 20, 1), 50);
      return withProgress((await store.listOrdersByCustomer(s.customerId, limit)).filter((o) => o.status !== 'expired').map(orderView));
    },

    async trackOrder(ctx, input) {
      const { number, mobile } = parseInput(trackOrderSchema, input);
      const s = await session(ctx);
      await rateLimit(s, 'track-order', 10, 'Too many order lookups. Please try again in an hour, or WhatsApp us.');
      const key = `track:${number.toUpperCase()}`;
      const notFound = () => new PortsError('not_found', "We couldn't find an order with that number and mobile.", 404);
      // Per order number too (a new session is just a dropped cookie): after TRACK_TRIES wrong mobiles, that number
      // answers "not found" for TRACK_LOCK_MINUTES even with the right mobile, so numbers can't be walked for one mobile.
      // Read, count and save under one lock (any server), so requests sent at once can't all read a low count.
      const o = await store.withLock(`login:${key}`, async () => {
        const t = now();
        const att = (await store.getLoginAttempts(key)) ?? { key, failures: 0, lockedUntil: null };
        if (att.lockedUntil && new Date(att.lockedUntil) > t) throw notFound();
        if (att.lockedUntil) Object.assign(att, { failures: 0, lockedUntil: null });
        const found = await store.getOrderByNumber(number.toUpperCase());
        const phone = normalizeMobile(mobile, opts.country);
        // Same answer for an unknown number and a wrong mobile; the compare takes the same time either way.
        const ok = sameSecret(found?.contact.phone ?? '', phone ?? '-') && !!found && !!phone;
        if (!ok || !found) {
          att.failures += 1;
          if (att.failures >= LIMITS.TRACK_TRIES) Object.assign(att, { failures: 0, lockedUntil: new Date(t.getTime() + minutes(LIMITS.TRACK_LOCK_MINUTES)).toISOString() });
          await store.saveLoginAttempts(att);
          throw notFound();
        }
        if (att.failures) await store.saveLoginAttempts({ key, failures: 0, lockedUntil: null });
        return found;
      });
      const masked = o.contact.email.replace(/^(.).*(@.*)$/, '$1***$2');
      const [view] = await withProgress([orderView(o)]);
      return { order: { ...view, email: masked }, accessToken: sign('order', o.orderId) };
    },

    async getCustomer(ctx): Promise<Customer | null> {
      const s = await session(ctx);
      if (!s.customerId) return null;
      const c = await store.getCustomer(s.customerId);
      return c ? customerView(c) : null;
    },

    async register(ctx, input) {
      needPasswordAccounts();
      const v = parseInput(registerSchema, input);
      const email = v.email.trim().toLowerCase();
      const phone = normalizeMobile(v.mobile, opts.country);
      if (!phone) throw new PortsError('invalid_input', 'Please enter a mobile number like 077 123 4567.', 422, 'mobile');
      const s = await session(ctx);
      await rateLimit(s, 'register', REGISTERS_PER_HOUR, 'Too many sign-ups from this browser. Try again in an hour.');
      await ipLimit(ctx);
      // Hash first, every time (the slow part), so a taken email answers in the same time as a new one.
      const password = await hashPassword(v.password);
      // The same answer whether or not the email has an account (DC, 3 Nov). A taken email's inbox is told it already
      // has an account, with NO link in it (DC, 4 Nov): the shopper signs in, or asks for a link with "Forgot password".
      // The password typed here is not used, so only the inbox's owner can get into that account and its orders.
      const taken = await store.getCustomerByEmail(email);
      if (taken) {
        await accountExistsEmail(taken.id).catch((err) => console.warn(`[customers] sign-up email for a taken address not sent (${errCode(err)})`));
        return { status: 'check_email' };
      }
      let verify: IssuedLink | null = null;
      const made = await store.withLock('customers', async () => {
        if (await store.getCustomerByEmail(email)) return null; // taken a moment ago: the same answer, nothing made
        // One account per mobile, without saying so: the account is made without it (add it later on the profile).
        const phoneTaken = !!(await store.getCustomerByPhone(phone));
        const firstName = v.firstName.replace(/\s+/g, ' ');
        const lastName = v.lastName.replace(/\s+/g, ' ');
        const t = now().toISOString();
        const c: CustomerRecord = {
          id: randomUUID(), email, firstName, lastName, name: `${firstName} ${lastName}`, phone: phoneTaken ? null : phone,
          password, passwordChangedAt: t, createdAt: t,
          consent: { version: v.consent.version, acceptedAt: t },
          emailVerifiedAt: null,
        };
        // Confirm the email by a link (DN-15); opening it signs in. The mobile is not checked by a code.
        verify = await issueVerification(c);
        await store.saveCustomer(c);
        return c;
      });
      if (!made) return { status: 'check_email' };
      // After the lock. A failed send leaves the account unconfirmed; signing in and "Send the link again" sends another.
      const issued = verify as IssuedLink | null;
      if (issued) await opts.mailer.send(issued.mail).catch((err) => console.warn(`[customers] confirmation email not sent (${errCode(err)})`));
      await customerChanged(made.id); // a new ERP Customer (never with the password)
      return { status: 'check_email', ...(opts.exposeDevCodes && issued ? { devLink: issued.link } : {}) };
    },

    async verifyEmail(ctx, input) {
      const { token, password } = parseInput(verifyEmailSchema, input);
      const s = await session(ctx);
      const tokenHash = sign('email-verify', token);
      const invalid = () => new PortsError('token_invalid', 'This confirmation link has run out or was already used. Ask for a new one.', 400);
      const live = async () => {
        const r = await store.getEmailVerification(tokenHash);
        if (!r || r.usedAt || new Date(r.expiresAt) <= now()) throw invalid();
        const c = await store.getCustomer(r.customerId);
        if (!c || c.email !== r.email) throw invalid(); // made for an email the account no longer has
        return { r, c };
      };
      // Only the account's owner confirms: a browser signed in to it, or the account's password. Anyone can sign up
      // with someone else's email; that person clicking "confirm" must not confirm (and hand over) the account.
      const first = await live();
      const owner = s.customerId === first.c.id;
      if (!owner) {
        if (!password) throw new PortsError('forbidden', 'Enter your password to confirm your email.', 401, 'password');
        const attemptKey = `customer:${first.c.id}`;
        await store.withLock(`login:${attemptKey}`, () => passwordGate(attemptKey, first.c.password, password, () =>
          new PortsError('login_invalid', 'That password is not right.', 401, 'password')));
      }
      const done = await store.withLock('customers', async () => {
        const { r, c } = await live(); // again, under the lock: single use
        const t = now();
        await store.saveEmailVerification({ ...r, usedAt: t.toISOString() });
        if (c.emailVerifiedAt) return { c, changed: false };
        c.emailVerifiedAt = t.toISOString();
        await store.saveCustomer(c);
        return { c, changed: true };
      });
      if (!owner) {
        s.customerId = done.c.id; // the password was right: sign this browser in
        await store.saveSession(s);
      }
      if (done.changed) await customerChanged(done.c.id); // the ERP learns the email is confirmed
      return customerView(done.c);
    },

    async resendVerification(ctx) {
      const { customer } = await signedIn(ctx);
      const tooMany = () => new PortsError('too_many_tries', 'We have sent several links in the last hour. Check your inbox, or try again in an hour.', 429);
      await ipLimit(ctx);
      const issued = await store.withLock('customers', async () => {
        const c = await store.getCustomer(customer.id);
        if (!c) throw new PortsError('forbidden', 'Please sign in first.', 401);
        if (c.emailVerifiedAt) return null;
        const made = await issueVerification(c);
        if (!made) throw tooMany();
        await store.saveCustomer(c);
        return made;
      });
      if (!issued) return { status: 'already_verified' };
      await opts.mailer.send(issued.mail); // after the lock
      return { status: 'sent', ...(opts.exposeDevCodes ? { devLink: issued.link } : {}) };
    },

    async requestPasswordReset(ctx, input) {
      needPasswordAccounts();
      const { login } = parseInput(passwordResetRequestSchema, input);
      const s = await session(ctx);
      await rateLimit(s, 'password-reset', RESET_REQUESTS_PER_HOUR, 'Too many reset links asked for. Try again in an hour.');
      await ipLimit(ctx);
      const { customer } = await findByLogin(login);
      // The same answer whether or not there is an account (no account enumeration). An account with no password yet
      // (made by a guest order, DN-16) gets a setup link: how a guest whose first link ran out or was lost gets in.
      if (!customer) return { status: 'sent' };
      const link = await emailWayIn(customer.id, { setup: 'You asked for a link to get into your account.', reset: null });
      return { status: 'sent', ...(opts.exposeDevCodes && link ? { devLink: link } : {}) };
    },

    async resetPassword(ctx, input) {
      needPasswordAccounts();
      const { token, password } = parseInput(resetPasswordSchema, input);
      const s = await session(ctx);
      const tokenHash = sign('password-reset', token);
      const invalid = () => new PortsError('token_invalid', 'This reset link has run out or was already used. Ask for a new one.', 400);
      const early = await store.getPasswordReset(tokenHash);
      if (!early || early.usedAt || new Date(early.expiresAt) <= now()) throw invalid(); // before the (slow) hashing
      const newHash = await hashPassword(password);
      let confirmed = false;
      const customer = await store.withLock(`password-reset:${tokenHash}`, async () => {
        const r = await store.getPasswordReset(tokenHash);
        const t = now();
        if (!r || r.usedAt || new Date(r.expiresAt) <= t) throw invalid();
        const c = await store.getCustomer(r.customerId);
        // A link made before the last password change no longer works (so an older, unused link dies with a reset).
        if (!c || (c.passwordChangedAt && new Date(r.createdAt) < new Date(c.passwordChangedAt))) throw invalid();
        // A link sent to an email the account no longer has is dead (the old inbox must not get the account back).
        if (r.email && r.email !== c.email) throw invalid();
        await store.savePasswordReset({ ...r, usedAt: t.toISOString() });
        c.password = newHash;
        c.passwordChangedAt = t.toISOString();
        // The link was opened from the inbox it was sent to, so that email is confirmed (as setupAccount does). Only
        // while the account still has that email (links made before the email was kept say nothing about it).
        if (!c.emailVerifiedAt && r.email && r.email === c.email) {
          c.emailVerifiedAt = t.toISOString();
          confirmed = true;
        }
        await store.saveCustomer(c);
        await store.saveLoginAttempts({ key: `customer:${c.id}`, failures: 0, lockedUntil: null }); // a new password ends a lock
        return c;
      });
      if (confirmed) await customerChanged(customer.id); // the ERP learns the email is confirmed
      // This session is signed in; every other session of the account is signed out (whoever got in before the reset).
      s.customerId = customer.id;
      await store.saveSession(s);
      await store.signOutOtherSessions(customer.id, s.id);
      return customerView(customer);
    },

    async setupAccount(ctx, input) {
      needPasswordAccounts();
      const v = parseInput(setupAccountSchema, input);
      const s = await session(ctx);
      await rateLimit(s, 'account-setup', SETUPS_PER_HOUR, 'Too many tries. Try again in an hour.');
      const tokenHash = sign('account-setup', v.token);
      const invalid = () => new PortsError('token_invalid', 'This link has run out or was already used. Ask for a new one.', 400);
      const early = await store.getAccountSetup(tokenHash);
      if (!early || early.usedAt || new Date(early.expiresAt) <= now()) throw invalid(); // before the (slow) hashing
      const newHash = await hashPassword(v.password);
      const customer = await store.withLock('customers', async () => {
        const r = await store.getAccountSetup(tokenHash);
        const t = now();
        if (!r || r.usedAt || new Date(r.expiresAt) <= t) throw invalid();
        const c = await store.getCustomer(r.customerId);
        // Only for an account with no password yet, and only for the address the link was sent to.
        if (!c || c.password || c.email !== r.email) throw invalid();
        const at = t.toISOString();
        await store.saveAccountSetup({ ...r, usedAt: at });
        await store.endAccountSetups(c.id, at); // the account's other setup links stop working
        c.password = newHash;
        c.passwordChangedAt = at;
        c.emailVerifiedAt ??= at; // the link was opened from this inbox, so the email is confirmed
        c.consent = { version: v.consent.version, acceptedAt: at };
        await store.saveCustomer(c);
        await store.saveLoginAttempts({ key: `customer:${c.id}`, failures: 0, lockedUntil: null });
        return c;
      });
      // This session is signed in; any other session of the account is signed out.
      s.customerId = customer.id;
      await store.saveSession(s);
      await store.signOutOtherSessions(customer.id, s.id);
      await customerChanged(customer.id); // the ERP learns the email is confirmed
      return customerView(customer);
    },

    async updateProfile(ctx, input) {
      const v = parseInput(updateProfileSchema, input);
      const email = v.email.trim().toLowerCase();
      const phone = normalizeMobile(v.mobile, opts.country);
      if (!phone) throw new PortsError('invalid_input', 'Please enter a mobile number like 077 123 4567.', 422, 'mobile');
      const { customer } = await signedIn(ctx);
      const tidy = (x: string) => x.replace(/\s+/g, ' ');
      // First and last name as given; or one name field split at the first space (older callers).
      const parts = v.firstName !== undefined && v.lastName !== undefined
        ? { firstName: tidy(v.firstName), lastName: tidy(v.lastName) }
        : (() => {
            const [first, ...rest] = tidy(v.name!).split(' ');
            return { firstName: first || null, lastName: rest.join(' ') || null };
          })();
      const name = [parts.firstName, parts.lastName].filter(Boolean).join(' ');
      const emailChanged = email !== customer.email;
      const phoneChanged = phone !== (customer.phone ?? null);
      // Email and mobile are sign-in details on password shops: changing one needs the current password.
      const needsPassword = emailChanged || (phoneChanged && opts.signIn === 'password');
      if (needsPassword) {
        if (!customer.password) {
          throw new PortsError('sign_in_disabled', 'This account signs in without a password, so its email cannot be changed here.', 409, emailChanged ? 'email' : 'mobile');
        }
        if (!v.currentPassword) {
          throw new PortsError('invalid_input', 'Enter your current password to change your email or mobile number.', 422, 'currentPassword');
        }
        await checkCurrentPassword(customer, v.currentPassword); // before the "taken" check, so it can't be used to probe
      }
      const sameName = name === (customer.name ?? null) && parts.firstName === customer.firstName && parts.lastName === customer.lastName;
      if (!emailChanged && !phoneChanged && sameName) return customerView(customer); // nothing changed
      let verify: IssuedLink | null = null;
      const saved = await store.withLock('customers', async () => {
        const c = await store.getCustomer(customer.id);
        if (!c) throw new PortsError('forbidden', 'Please sign in first.', 401);
        const otherEmail = emailChanged ? await store.getCustomerByEmail(email) : null;
        if (otherEmail && otherEmail.id !== c.id) throw new PortsError('account_exists', 'Another account already uses this email.', 409, 'email');
        const otherPhone = phoneChanged ? await store.getCustomerByPhone(phone) : null;
        if (otherPhone && otherPhone.id !== c.id) throw new PortsError('account_exists', 'Another account already uses this mobile number.', 409, 'mobile');
        const next: CustomerRecord = { ...c, ...parts, name, email, phone };
        if (email !== c.email) {
          // A new email starts unconfirmed (DN-15): older links die (they name the old address) and a new one is sent
          // (quietly skipped past the hourly cap; "Send the link again" then says so).
          next.emailVerifiedAt = null;
          verify = await issueVerification(next);
        }
        await store.saveCustomer(next);
        return next;
      });
      const issued = verify as IssuedLink | null;
      if (issued) await opts.mailer.send(issued.mail).catch((err) => console.warn(`[customers] confirmation email not sent (${errCode(err)})`));
      await customerChanged(saved.id);
      return customerView(saved);
    },

    async changePassword(ctx, input) {
      needPasswordAccounts();
      const v = parseInput(changePasswordSchema, input);
      const { customer } = await signedIn(ctx);
      await checkCurrentPassword(customer, v.currentPassword);
      const hash = await hashPassword(v.newPassword);
      await store.withLock('customers', async () => {
        const c = await store.getCustomer(customer.id);
        if (!c) throw new PortsError('forbidden', 'Please sign in first.', 401);
        // passwordChangedAt also kills reset links made before now. Nothing goes to the ERP: passwords stay here.
        await store.saveCustomer({ ...c, password: hash, passwordChangedAt: now().toISOString() });
      });
      // Other browsers signed in to the account are signed out; this one stays in.
      await store.signOutOtherSessions(customer.id, ctx.sessionId);
      kickCustomerSync();
    },

    async listAddresses(ctx) {
      const { customer } = await signedIn(ctx);
      kickCustomerSync();
      return byDefault(await store.listAddresses(customer.id)).map(addressView);
    },

    async saveAddress(ctx, input) {
      const v = parseInput(addressSchema, input);
      const phone = normalizeMobile(v.phone, opts.country);
      if (!phone) throw new PortsError('invalid_input', 'Please enter a mobile number like 077 123 4567.', 422, 'phone');
      const { customer } = await signedIn(ctx);
      const saved = await store.withLock(`addresses:${customer.id}`, async () => {
        const list = await store.listAddresses(customer.id);
        const t = now().toISOString();
        const fields = { label: v.label || null, name: v.name.replace(/\s+/g, ' '), line1: v.line1, line2: v.line2, city: v.city, district: v.district, phone };
        let rec: AddressRecord;
        if (v.id) {
          const old = ownAddress(list, v.id);
          rec = { ...old, ...fields, defaultBilling: isBilling(old), updatedAt: t };
        } else {
          if (list.length >= LIMITS.MAX_ADDRESSES) {
            throw new PortsError('address_book_full', `You can keep up to ${LIMITS.MAX_ADDRESSES} addresses. Remove one to add another.`, 409);
          }
          rec = { id: randomUUID(), customerId: customer.id, ...fields, isDefault: false, defaultBilling: false, createdAt: t, updatedAt: t };
        }
        const others = list.filter((a) => a.id !== rec.id);
        // Exactly one default per role (shipping, billing): the first address, or the one asked for. A default stays
        // default until another is chosen.
        if (v.isDefault || v.defaultShipping || !others.some((a) => a.isDefault)) rec.isDefault = true;
        if (v.isDefault || v.defaultBilling || !others.some(isBilling)) rec.defaultBilling = true;
        for (const o of others) {
          const shipping = rec.isDefault ? false : o.isDefault;
          const billing = rec.defaultBilling ? false : isBilling(o);
          if (shipping !== o.isDefault || billing !== o.defaultBilling) await store.saveAddress({ ...o, isDefault: shipping, defaultBilling: billing, updatedAt: t });
        }
        await store.saveAddress(rec);
        return rec;
      });
      await customerChanged(customer.id);
      return addressView(saved);
    },

    async deleteAddress(ctx, id) {
      const { customer } = await signedIn(ctx);
      await store.withLock(`addresses:${customer.id}`, async () => {
        const list = await store.listAddresses(customer.id);
        const gone = ownAddress(list, id);
        await store.deleteAddress(gone.id);
        const rest = list.filter((a) => a.id !== gone.id);
        if (!rest.length) return;
        // A removed default (of either role) passes to the oldest other address.
        const oldest = rest[0];
        const shipping = gone.isDefault || oldest.isDefault;
        const billing = isBilling(gone) || isBilling(oldest);
        if (shipping !== oldest.isDefault || billing !== oldest.defaultBilling) {
          await store.saveAddress({ ...oldest, isDefault: shipping, defaultBilling: billing, updatedAt: now().toISOString() });
        }
      });
      await customerChanged(customer.id);
    },

    async setDefaultAddress(ctx, id, role = 'both') {
      const which = parseInput(addressRoleSchema, role);
      const { customer } = await signedIn(ctx);
      const changed = await store.withLock(`addresses:${customer.id}`, async () => {
        const list = await store.listAddresses(customer.id);
        const chosen = ownAddress(list, id);
        const t = now().toISOString();
        let any = false;
        for (const a of list) {
          const me = a.id === chosen.id;
          const shipping = which === 'billing' ? a.isDefault : me;
          const billing = which === 'shipping' ? isBilling(a) : me;
          if (shipping !== a.isDefault || billing !== isBilling(a)) any = true;
          if (shipping !== a.isDefault || billing !== a.defaultBilling) await store.saveAddress({ ...a, isDefault: shipping, defaultBilling: billing, updatedAt: t });
        }
        return any;
      });
      if (changed) await customerChanged(customer.id);
    },

    async flushCustomerSync(q = {}) {
      if (!backend.upsertCustomer) return { attempted: 0, delivered: 0, failed: 0 };
      if (flushing) await flushing; // let a background run finish first, so one change is not sent twice at once
      return flushDue(Math.min(Math.max(q.limit ?? 50, 1), 500));
    },

    settlePending() {
      settling ??= (async () => {
        let checked = 0;
        for (const o of await store.ordersToSettle(new Date(now().getTime() - LATE_PAYMENT_WINDOW_MS), SETTLE_BATCH)) {
          try {
            await store.withLock(`order:${o.orderId}`, async () => {
              const fresh = await store.getOrder(o.orderId);
              if (fresh) await settle(fresh);
            });
            checked++;
          } catch (err) {
            console.warn(`[orders] ${o.number}: background check failed (${errCode(err)}); tried again on the next run`);
          }
        }
        return { checked };
      })().finally(() => {
        settling = null;
      });
      return settling;
    },
  };

  return ports;
}
