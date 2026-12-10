import type { Address, Contact, DeliveryOption, OrderStatus, QuoteLine } from '../contract.ts';

/*
 * Where the commerce core keeps shopper state (sessions, carts, holds, quotes, orders, customers).
 * The ERP never holds any of this. `MemoryStore` is used by the mock and tests;
 * a Postgres store (the site's own database) comes with the real connector adapter.
 * Every method is async so the Postgres store can drop in without changing the core.
 */

export interface SessionRecord {
  id: string;
  cartId: string | null;
  customerId: string | null;
  contact: Contact | null;
  fulfilmentId: string | null;
  /** When this session last did a rate-limited action (register, password-reset), for per-session limits. */
  recent?: Record<string, string[]>;
}

export interface CartRecord {
  id: string;
  status: 'open' | 'checking_out' | 'ordered';
  lines: { lineId: string; uid: string; qty: number }[];
  /** Bumped on every change, so a quote can tell if the cart moved after it. */
  revision: number;
  /** While status is checking_out: the order being paid for (so an abandoned payment can be noticed and undone). */
  pendingOrderId?: string | null;
  updatedAt: string;
}

export interface HoldRecord {
  cartId: string;
  lines: { uid: string; qty: number }[];
  expiresAt: string;
}

export interface QuoteRecord {
  quoteId: string;
  cartId: string;
  cartRevision: number;
  lines: QuoteLine[];
  subtotalMinor: number;
  deliveryMinor: number;
  discountMinor: number;
  taxMinor: number;
  totalMinor: number;
  currency: string;
  fulfilment: DeliveryOption;
  contact: Contact;
  expiresAt: string;
  holdExpiresAt: string;
}

export interface OrderRecord {
  orderId: string;
  number: string;
  sessionId: string;
  customerId: string | null;
  cartId: string;
  quoteId: string;
  status: OrderStatus;
  lines: QuoteLine[];
  /** From the quote. Optional so records kept before these fields existed still load. */
  subtotalMinor?: number;
  discountMinor?: number;
  deliveryMinor?: number;
  totalMinor: number;
  currency: string;
  fulfilment: DeliveryOption;
  contact: Contact;
  paymentReference: string;
  transactionId: string | null;
  /** When the payment was confirmed. Set once, never changed (the ERP uses it, and retries must send the same value). */
  paidAt: string | null;
  erpRef: string | null;
  /** The secret link to the order page, put in the confirmation email. */
  orderLink: string;
  confirmationSent: boolean;
  /**
   * Guest orders on password shops (DN-16): what happened when the order was confirmed. Set once, so retries never
   * make a second account. 'created': a new account was made for the order; 'linked': it went on an account the email
   * already had; 'failed': that went wrong (logged), the order stands. `setupDue`: a setup link still has to be emailed.
   */
  guestAccount?: { status: 'created' | 'linked' | 'unconfirmed' | 'failed'; customerId?: string; setupDue?: boolean; passwordless?: boolean };
  createdAt: string;
  updatedAt: string;
}

export interface SignInCodeRecord {
  email: string;
  codeHash: string;
  expiresAt: string;
  triesLeft: number;
  /** When codes were sent to this address recently (rate limit). */
  sentAt: string[];
}

/** A password hashed with Node's scrypt. Only the salt, the hash and the cost settings are kept. */
export interface PasswordHash {
  algo: 'scrypt';
  /** base64 */
  salt: string;
  /** base64 */
  hash: string;
  N: number;
  r: number;
  p: number;
  keylen: number;
}

export interface CustomerRecord {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  createdAt: string;
  /** Password accounts only. */
  name?: string | null;
  /** E.164, unique across customers (password accounts). */
  phone?: string | null;
  password?: PasswordHash | null;
  /** Reset links made before this time no longer work. */
  passwordChangedAt?: string | null;
  /** When reset emails were sent to this account recently (quietly capped, so nobody can flood an inbox). */
  resetSentAt?: string[];
  /** The ERP Customer this account is synced to, once the ERP has answered. */
  erpRef?: string | null;
  /** The sign-up consent: which wording version was ticked, and when. */
  consent?: { version: string; acceptedAt: string } | null;
  /** When the current email was confirmed; null (or missing, for older records) until then. Cleared on an email change. */
  emailVerifiedAt?: string | null;
  /** When confirmation emails were sent to this account recently (at most LIMITS.EMAIL_VERIFY_SENDS_PER_HOUR an hour). */
  verifySentAt?: string[];
  /** 'guest-order': made for a guest order (DN-16), with no password until the shopper opens the setup link. */
  createdFrom?: 'guest-order' | null;
}

/** A saved address. The customer id ties it to its owner; only the owner's calls can see or change it. */
export interface AddressRecord extends Omit<Address, 'defaultShipping' | 'defaultBilling'> {
  /** The default billing address (`isDefault` is the default shipping one). Missing on older records: follows `isDefault`. */
  defaultBilling?: boolean;
  customerId: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * The customer sync outbox: one row per customer. `revision` rises with every profile or address change; the change
 * is delivered once `sentRevision` catches up. `dueAt` is when to try next (null: nothing waiting).
 */
export interface CustomerSyncRecord {
  customerId: string;
  revision: number;
  /** When the change behind `revision` was made on the site (the edit, not the send). Absent on older rows. */
  editedAt?: string | null;
  sentRevision: number;
  dueAt: string | null;
  /** Failed tries since the last delivery (sets the wait before the next one). */
  attempts: number;
  /** The last failure as a reason code only (no shopper data). */
  lastError: string | null;
  lastSentAt: string | null;
}

/** Wrong-password count for one key: `customer:<id>`, or `login:<what was typed>` when no account matches. */
export interface LoginAttemptRecord {
  key: string;
  failures: number;
  lockedUntil: string | null;
}

/** A password reset link. Only an HMAC of the token is kept; the token itself is only ever in the email. */
export interface PasswordResetRecord {
  tokenHash: string;
  customerId: string;
  /** The email the link was sent to (absent on links made before it was kept). */
  email?: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
}

/** An email confirmation link. Only an HMAC of the token is kept; the token itself is only ever in the email. */
export interface EmailVerificationRecord {
  tokenHash: string;
  customerId: string;
  /** The address the link was sent to: the link only confirms that address (dead once the email changes). */
  email: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
}

/**
 * An account setup link (DN-16): the link an account made by a guest order gets to set its password. Only an HMAC of
 * the token is kept; the token itself is only ever in the email.
 */
export interface AccountSetupRecord {
  tokenHash: string;
  customerId: string;
  /** The address the link was sent to (the link proves this address). */
  email: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
}

export interface Store {
  getSession(id: string): Promise<SessionRecord | null>;
  saveSession(s: SessionRecord): Promise<void>;
  /** Sign a customer out of every session except `keepSessionId` (after a password reset or change). Returns how many. */
  signOutOtherSessions(customerId: string, keepSessionId: string): Promise<number>;

  getCart(id: string): Promise<CartRecord | null>;
  saveCart(c: CartRecord): Promise<void>;

  /** Holds that have not expired at `now`, from every cart. */
  activeHolds(now: Date): Promise<HoldRecord[]>;
  saveHold(h: HoldRecord): Promise<void>;
  releaseHold(cartId: string): Promise<void>;

  getQuote(id: string): Promise<QuoteRecord | null>;
  saveQuote(q: QuoteRecord): Promise<void>;

  getOrder(id: string): Promise<OrderRecord | null>;
  saveOrder(o: OrderRecord): Promise<void>;
  /** By the friendly number, e.g. CO-10001. */
  getOrderByNumber(number: string): Promise<OrderRecord | null>;
  /** A customer's orders, newest first. */
  listOrdersByCustomer(customerId: string, limit: number): Promise<OrderRecord[]>;
  /** A rising number for friendly order numbers. */
  nextOrderSeq(): Promise<number>;
  /**
   * Orders the background check must look at, oldest first: every awaiting_payment and paid order, and declined or
   * expired orders made after `lateSince` (money can still arrive for those).
   */
  ordersToSettle(lateSince: Date, limit: number): Promise<OrderRecord[]>;

  getSignInCode(email: string): Promise<SignInCodeRecord | null>;
  saveSignInCode(r: SignInCodeRecord): Promise<void>;
  deleteSignInCode(email: string): Promise<void>;

  getCustomerByEmail(email: string): Promise<CustomerRecord | null>;
  /** By mobile number in E.164. */
  getCustomerByPhone(phone: string): Promise<CustomerRecord | null>;
  getCustomer(id: string): Promise<CustomerRecord | null>;
  saveCustomer(c: CustomerRecord): Promise<void>;

  getLoginAttempts(key: string): Promise<LoginAttemptRecord | null>;
  saveLoginAttempts(r: LoginAttemptRecord): Promise<void>;

  getPasswordReset(tokenHash: string): Promise<PasswordResetRecord | null>;
  savePasswordReset(r: PasswordResetRecord): Promise<void>;

  getEmailVerification(tokenHash: string): Promise<EmailVerificationRecord | null>;
  saveEmailVerification(r: EmailVerificationRecord): Promise<void>;

  getAccountSetup(tokenHash: string): Promise<AccountSetupRecord | null>;
  saveAccountSetup(r: AccountSetupRecord): Promise<void>;
  /** Mark every unused setup link of a customer as used at `at` (after the account is set up). Returns how many. */
  endAccountSetups(customerId: string, at: string): Promise<number>;

  /** A customer's addresses, oldest first. */
  listAddresses(customerId: string): Promise<AddressRecord[]>;
  getAddress(id: string): Promise<AddressRecord | null>;
  saveAddress(a: AddressRecord): Promise<void>;
  deleteAddress(id: string): Promise<void>;

  getCustomerSync(customerId: string): Promise<CustomerSyncRecord | null>;
  saveCustomerSync(r: CustomerSyncRecord): Promise<void>;
  /** Outbox rows due at `now` (dueAt <= now), soonest first. */
  dueCustomerSyncs(now: Date, limit: number): Promise<CustomerSyncRecord[]>;

  /** Run `fn` so that no other caller (on any server) runs a `withLock` of the same name at the same time. */
  withLock<T>(name: string, fn: () => Promise<T>): Promise<T>;
  /** Run `fn` as if outside any withLock (for background work started inside one, which must not use its connection). */
  runOutsideLock<T>(fn: () => T): T;
}

const clone = <T>(v: T): T => structuredClone(v);

/** Keeps everything in memory. Lost on restart: fine for the mock, demos and tests. */
export class MemoryStore implements Store {
  private sessions = new Map<string, SessionRecord>();
  private carts = new Map<string, CartRecord>();
  private holds = new Map<string, HoldRecord>();
  private quotes = new Map<string, QuoteRecord>();
  private orders = new Map<string, OrderRecord>();
  private codes = new Map<string, SignInCodeRecord>();
  private customers = new Map<string, CustomerRecord>();
  private attempts = new Map<string, LoginAttemptRecord>();
  private resets = new Map<string, PasswordResetRecord>();
  private verifications = new Map<string, EmailVerificationRecord>();
  private setups = new Map<string, AccountSetupRecord>();
  private addresses = new Map<string, AddressRecord>();
  private syncs = new Map<string, CustomerSyncRecord>();
  private seq = 10000;
  private locks = new Map<string, Promise<unknown>>();

  async getSession(id: string) { return clone(this.sessions.get(id) ?? null); }
  async saveSession(s: SessionRecord) { this.sessions.set(s.id, clone(s)); }
  async signOutOtherSessions(customerId: string, keepSessionId: string) {
    let n = 0;
    for (const s of this.sessions.values()) if (s.customerId === customerId && s.id !== keepSessionId) { s.customerId = null; n++; }
    return n;
  }
  async getCart(id: string) { return clone(this.carts.get(id) ?? null); }
  async saveCart(c: CartRecord) { this.carts.set(c.id, clone(c)); }
  async activeHolds(now: Date) {
    return clone([...this.holds.values()].filter((h) => new Date(h.expiresAt) > now));
  }
  async saveHold(h: HoldRecord) { this.holds.set(h.cartId, clone(h)); }
  async releaseHold(cartId: string) { this.holds.delete(cartId); }
  async getQuote(id: string) { return clone(this.quotes.get(id) ?? null); }
  async saveQuote(q: QuoteRecord) { this.quotes.set(q.quoteId, clone(q)); }
  async getOrder(id: string) { return clone(this.orders.get(id) ?? null); }
  async saveOrder(o: OrderRecord) { this.orders.set(o.orderId, clone(o)); }
  async getOrderByNumber(number: string) { return clone([...this.orders.values()].find((o) => o.number === number) ?? null); }
  async listOrdersByCustomer(customerId: string, limit: number) {
    return clone([...this.orders.values()].filter((o) => o.customerId === customerId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit));
  }
  async nextOrderSeq() { this.seq += 1; return this.seq; }
  async ordersToSettle(lateSince: Date, limit: number) {
    return clone([...this.orders.values()]
      .filter((o) => o.status === 'awaiting_payment' || o.status === 'paid' || ((o.status === 'declined' || o.status === 'expired') && new Date(o.createdAt) > lateSince))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(0, limit));
  }
  async getSignInCode(email: string) { return clone(this.codes.get(email) ?? null); }
  async saveSignInCode(r: SignInCodeRecord) { this.codes.set(r.email, clone(r)); }
  async deleteSignInCode(email: string) { this.codes.delete(email); }
  async getCustomerByEmail(email: string) {
    return clone([...this.customers.values()].find((c) => c.email === email) ?? null);
  }
  async getCustomerByPhone(phone: string) {
    return clone([...this.customers.values()].find((c) => !!c.phone && c.phone === phone) ?? null);
  }
  async getCustomer(id: string) { return clone(this.customers.get(id) ?? null); }
  async saveCustomer(c: CustomerRecord) {
    // Same rule as the Postgres unique indexes: one account per email and per mobile.
    for (const o of this.customers.values()) {
      if (o.id !== c.id && (o.email === c.email || (!!c.phone && o.phone === c.phone))) throw new Error('MemoryStore: duplicate customer email or phone');
    }
    this.customers.set(c.id, clone(c));
  }
  async getLoginAttempts(key: string) { return clone(this.attempts.get(key) ?? null); }
  async saveLoginAttempts(r: LoginAttemptRecord) { this.attempts.set(r.key, clone(r)); }
  async getPasswordReset(tokenHash: string) { return clone(this.resets.get(tokenHash) ?? null); }
  async savePasswordReset(r: PasswordResetRecord) { this.resets.set(r.tokenHash, clone(r)); }
  async getEmailVerification(tokenHash: string) { return clone(this.verifications.get(tokenHash) ?? null); }
  async saveEmailVerification(r: EmailVerificationRecord) { this.verifications.set(r.tokenHash, clone(r)); }
  async getAccountSetup(tokenHash: string) { return clone(this.setups.get(tokenHash) ?? null); }
  async saveAccountSetup(r: AccountSetupRecord) { this.setups.set(r.tokenHash, clone(r)); }
  async endAccountSetups(customerId: string, at: string) {
    let n = 0;
    for (const r of this.setups.values()) if (r.customerId === customerId && !r.usedAt) { r.usedAt = at; n++; }
    return n;
  }
  async listAddresses(customerId: string) {
    return clone([...this.addresses.values()].filter((a) => a.customerId === customerId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
  }
  async getAddress(id: string) { return clone(this.addresses.get(id) ?? null); }
  async saveAddress(a: AddressRecord) { this.addresses.set(a.id, clone(a)); }
  async deleteAddress(id: string) { this.addresses.delete(id); }
  async getCustomerSync(customerId: string) { return clone(this.syncs.get(customerId) ?? null); }
  async saveCustomerSync(r: CustomerSyncRecord) { this.syncs.set(r.customerId, clone(r)); }
  async dueCustomerSyncs(now: Date, limit: number) {
    return clone([...this.syncs.values()].filter((r) => r.dueAt && new Date(r.dueAt) <= now).sort((a, b) => a.dueAt!.localeCompare(b.dueAt!)).slice(0, limit));
  }
  async withLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const before = this.locks.get(name) ?? Promise.resolve();
    const run = before.then(fn, fn);
    this.locks.set(name, run.catch(() => {}));
    return run;
  }
  runOutsideLock<T>(fn: () => T): T { return fn(); }
}
