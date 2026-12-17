import { sameOrigin } from '@surge/ui/features/add-to-cart/add-to-cart.server.ts';
import { normalizeMobile, type Address } from '@surge/ports';
import { account } from '../content/account.ts';
import { districts } from '../content/cart.ts';
import { toLocal } from './checkout.ts';
import { countryAlpha3, site } from './site.ts';
import { shop } from './shop.ts';

/*
 * Small helpers shared by the account pages (/account, /account/login, /account/register, /account/reset, /account/verify).
 * Passwords and reset tokens go straight to the ports (packages/ports); they are never logged, stored here or put in a URL
 * we make (the reset token arrives in the emailed link and is posted back in the form body).
 */

export const passwordAccounts = () => site().commerce.signIn === 'password';

/** Pages "Send the link again" may return to (no open redirect). */
const VERIFY_BACK = ['/account', '/account/profile', '/checkout'] as const;
export const verifyBack = (v: unknown): string => (VERIFY_BACK as readonly string[]).includes(String(v)) ? String(v) : '/account';

/**
 * Mock adapter only (no email leaves a demo shop): the newest confirmation link mailed to `email`, so a dev can open it.
 * Null for a real mailer or the storefront adapter. The link is only shown to the signed-in owner of that email.
 */
export async function devVerifyLink(email: string): Promise<string | null> {
  const dev = shop().dev;
  if (!dev) return null;
  const outbox = await dev.outbox(email);
  for (let i = outbox.length - 1; i >= 0; i--) {
    if (outbox[i].to !== email) continue;
    const hit = /https?:\/\/\S+\/account\/verify\?token=[A-Za-z0-9_-]{43}/.exec(outbox[i].text);
    if (hit) return hit[0];
  }
  return null;
}

/**
 * Mock adapter only: the newest account setup link (DN-16) mailed to `email`, so a dev can finish a guest order's
 * account without a mailbox. Null for a real mailer or a real adapter. The store never keeps the token; this reads the
 * mock's outbox only.
 */
export async function devSetupLink(email: string): Promise<string | null> {
  const dev = shop().dev;
  if (!dev) return null;
  const to = email.trim().toLowerCase();
  const outbox = await dev.outbox(to);
  for (let i = outbox.length - 1; i >= 0; i--) {
    if (outbox[i].to !== to) continue;
    const hit = /https?:\/\/\S+\/account\/setup\?token=[A-Za-z0-9_-]{43}/.exec(outbox[i].text);
    if (hit) return hit[0];
  }
  return null;
}

/** A form POST from a page of this site (CSRF check, on top of Astro's own origin check). */
export const fromThisSite = (request: Request) => request.method === 'POST' && sameOrigin(request);

/** Where to go after signing in: only a path on this site (no open redirect, even for //evil.com), else /account. */
export function safeNext(v: unknown): string {
  const s = String(v ?? '');
  return /^\/(?![/\\])[A-Za-z0-9/_.-]*$/.test(s) && !s.startsWith('/account/') ? s : '/account';
}

/** A form value as a trimmed string, at most `max` characters. Passwords are never trimmed. */
export const field = (f: FormData, name: string, max = 254, trim = true) => {
  const v = String(f.get(name) ?? '');
  return (trim ? v.trim() : v).slice(0, max);
};

// ---- saved addresses (/account/addresses and checkout)

export interface AddressValues {
  id: string;
  label: string;
  name: string;
  phone: string;
  line1: string;
  line2: string;
  city: string;
  district: string;
  makeDefault: boolean;
}
export type AddressErrors = Partial<Record<keyof AddressValues, string>>;

export const blankAddress = (): AddressValues => ({ id: '', label: '', name: '', phone: '', line1: '', line2: '', city: '', district: '', makeDefault: false });

/** The address form's values (lengths a little over the ports' limits, so an over-long value is refused, not cut). */
export function readAddressForm(f: FormData): AddressValues {
  return {
    id: field(f, 'id', 64),
    label: field(f, 'label', 60),
    name: field(f, 'name', 120).replace(/\s+/g, ' '),
    phone: field(f, 'phone', 30),
    line1: field(f, 'line1', 220),
    line2: field(f, 'line2', 220),
    city: field(f, 'city', 120),
    district: field(f, 'district', 100),
    makeDefault: f.get('makeDefault') === '1',
  };
}

/** Server checks with inline messages (the ports check again). */
export function checkAddress(v: AddressValues): AddressErrors {
  const e: AddressErrors = {};
  const m = account.errors;
  if (v.label.length > 40) e.label = m.label;
  if (!v.name || v.name.length > 100) e.name = m.name;
  if (!normalizeMobile(v.phone, countryAlpha3())) e.phone = m.mobile;
  if (!v.line1 || v.line1.length > 200) e.line1 = m.line1;
  if (v.line2.length > 200) e.line2 = m.line1;
  if (!v.city || v.city.length > 100) e.city = m.city;
  if (!districts.includes(v.district)) e.district = m.district;
  return e;
}

/** The ports' input from checked form values. */
export const toAddressInput = (v: AddressValues) => ({
  ...(v.id ? { id: v.id } : {}),
  label: v.label || null,
  name: v.name,
  phone: v.phone,
  line1: v.line1,
  line2: v.line2,
  city: v.city,
  district: v.district,
  ...(v.makeDefault ? { isDefault: true } : {}),
});

/** Form values for editing a saved address. */
export const addressValuesOf = (a: Address): AddressValues => ({
  id: a.id, label: a.label ?? '', name: a.name, phone: toLocal(a.phone), line1: a.line1, line2: a.line2, city: a.city, district: a.district, makeDefault: a.defaultShipping && a.defaultBilling,
});

/** How an address reads on the page, one line each. */
export const addressLines = (a: Address) => [a.name, a.line1, a.line2, `${a.city}, ${a.district}`, toLocal(a.phone)].filter(Boolean);
