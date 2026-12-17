import { createCommerce, MemoryStore, type Ports } from '../src/index.ts';
import { createMockBackend, type MockBackendOptions } from '../src/mock/backend.ts';

export const SECRET = 'test-secret-that-is-long-enough-123456';

export function setup(over: { signIn?: 'none' | 'email-code' | 'password'; start?: Date; catalogue?: MockBackendOptions['catalogue']; mobileSignIn?: boolean; displayNames?: () => Promise<Map<string, string>>; beforeSend?: (m: { to: string; subject: string; text: string }) => Promise<void>; store?: MemoryStore } = {}) {
  let t = (over.start ?? new Date('2026-10-28T10:00:00Z')).getTime();
  const clock = {
    now: () => new Date(t),
    advanceMinutes: (m: number) => {
      t += m * 60_000;
    },
  };
  const mock = createMockBackend({ gatewaySecret: `${SECRET}:gw`, catalogue: over.catalogue });
  const outbox: { to: string; subject: string; text: string }[] = [];
  const store = over.store ?? new MemoryStore();
  const ports: Ports = createCommerce({
    adapter: 'mock',
    backend: mock.backend,
    store,
    mailer: { send: async (m) => { await over.beforeSend?.(m); outbox.push(m); } },
    currency: 'LKR',
    country: 'LKA',
    orderPrefix: 'TST',
    shopName: 'Test Shop',
    siteOrigin: 'http://127.0.0.1:4321',
    signIn: over.signIn ?? 'email-code',
    fulfilmentKinds: ['delivery', 'pickup'],
    secret: SECRET,
    catalogueTtlMs: 0,
    exposeDevCodes: true,
    ...(over.mobileSignIn !== undefined ? { mobileSignIn: over.mobileSignIn } : {}),
    ...(over.displayNames ? { displayNames: over.displayNames } : {}),
    now: clock.now,
  });
  return { ports, mock, store, outbox, clock };
}

export const ctx = (n = 1) => ({ sessionId: `session-${String(n).padStart(12, '0')}` });

export const CONTACT = {
  email: 'shopper@example.com',
  firstName: 'Asha',
  lastName: 'Perera',
  phone: '+94771234567',
  address: { line1: '1 Galle Road', city: 'Colombo', postcode: '00300' },
  // Everyone gives a billing address at checkout (DC, 4 Nov).
  billingAddress: { line1: '1 Galle Road', city: 'Colombo', postcode: '00300' },
};

/** Cart with one tote, contact and Colombo delivery set; returns the quote. */
export async function readyToPay(ports: Ports, c = ctx(), contact: Parameters<Ports['setContact']>[1] = CONTACT) {
  await ports.addToCart(c, { handle: 'everyday-tote', qty: 2 });
  await ports.setContact(c, contact);
  await ports.setFulfilment(c, { optionId: 'delivery-colombo' });
  return ports.quoteCheckout(c);
}

/** A sign-up form as the register page sends it (DN-15). */
export const signUp = (o: { firstName?: string; lastName?: string; email: string; mobile: string; password: string; version?: string }) => ({
  firstName: o.firstName ?? 'Asha',
  lastName: o.lastName ?? 'Perera',
  email: o.email,
  mobile: o.mobile,
  password: o.password,
  confirmPassword: o.password,
  consent: { accepted: true as const, version: o.version ?? '2026-11-02' },
});

/** The confirmation link from register / resendVerification (mock: devLink), turned into the verifyEmail input. */
export const tokenOf = (link: string) => new URL(link).searchParams.get('token')!;

/** Sign up, confirm the email and save one address (default billing and shipping): ready for checkout. */
/** Sign up and then sign in with the password (sign-up itself signs nobody in): an unconfirmed member, plus the emailed link. */
export async function signedUp(ports: Ports, c: { sessionId: string }, input: Parameters<Ports['register']>[1]) {
  const r = await ports.register(c, input);
  const s = await ports.signIn(c, { method: 'password', login: input.email, password: input.password });
  if (s.status !== 'signed_in') throw new Error('not signed in');
  return { ...s.customer, devLink: r.devLink };
}

export async function verifiedMember(ports: Ports, c: { sessionId: string }, o: { email: string; mobile: string; password?: string }) {
  const me = await signedUp(ports, c, signUp({ password: 'long-enough-1', ...o }));
  await ports.verifyEmail(c, { token: tokenOf(me.devLink!) });
  await ports.saveAddress(c, { name: 'Asha Perera', line1: '1 Galle Road', city: 'Colombo', district: 'Colombo', phone: o.mobile });
  return me;
}

/** The checkout contact a signed-in customer sends (with a billing address). */
export const MEMBER_CONTACT = {
  email: 'shopper@example.com',
  firstName: 'Asha',
  lastName: 'Perera',
  phone: '+94771234567',
  address: { line1: '1 Galle Road', city: 'Colombo', postcode: '00300' },
  billingAddress: { line1: '1 Galle Road', city: 'Colombo', postcode: '00300' },
};

/** The mock payment's reference, from the hosted page address startPayment answers (like payments.lk's checkout url). */
export const refOf = (payment: unknown) => new URL((payment as { url: string }).url, 'http://shop.test').searchParams.get('ref')!;
