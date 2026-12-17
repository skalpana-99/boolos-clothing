import { PortsError, type Address, type Contact, type Customer } from '@surge/ports';
import { checkout, districts, paymentMethods, type PaymentMethod } from '../content/cart.ts';

/*
 * The one-step checkout form: what it posts, how it is checked, and how it becomes the ports contract's contact.
 * The browser's `required` attributes help, but these server checks decide: nothing goes to the ERP with a blank field.
 */

export interface CheckoutValues {
  name: string;
  mobile: string;
  email: string;
  line1: string;
  line2: string;
  city: string;
  district: string;
  /**
   * Signed-in customers only (DN-15): the billing address, and whether shipping is the same (checked by default; still
   * open with DC). line1..district above are the shipping (delivery) address, as for guests.
   */
  billLine1: string;
  billLine2: string;
  billCity: string;
  billDistrict: string;
  sameAsBilling: boolean;
  payment: PaymentMethod | '';
  notes: string;
}
export type CheckoutErrors = Partial<Record<keyof CheckoutValues, string>>;

export const LIMITS = { name: 200, mobile: 20, email: 254, line1: 200, line2: 200, city: 100, notes: 500 } as const;

export const blankValues = (): CheckoutValues => ({
  name: '', mobile: '', email: '', line1: '', line2: '', city: '', district: '',
  billLine1: '', billLine2: '', billCity: '', billDistrict: '', sameAsBilling: true, payment: 'payments_lk', notes: '',
});

export function readForm(f: FormData): CheckoutValues {
  const v = (k: string) => String(f.get(k) ?? '').trim();
  const payment = v('payment');
  return {
    name: v('name').replace(/\s+/g, ' '),
    mobile: v('mobile'),
    email: v('email'),
    line1: v('line1'),
    line2: v('line2'),
    city: v('city'),
    district: v('district'),
    billLine1: v('billLine1'),
    billLine2: v('billLine2'),
    billCity: v('billCity'),
    billDistrict: v('billDistrict'),
    sameAsBilling: f.get('sameAsBilling') === '1',
    payment: paymentMethods.some((m) => m.value === payment) ? (payment as PaymentMethod) : '',
    notes: v('notes'),
  };
}

/** "Shipping is the same as billing": the shipping fields become the billing ones. */
export const shipToBilling = (v: CheckoutValues): CheckoutValues => ({ ...v, line1: v.billLine1, line2: v.billLine2, city: v.billCity, district: v.billDistrict });

/** A Sri Lankan mobile number in international form (+947XXXXXXXX), from "077 123 4567", "0771234567", "+94 77 …". */
export function toE164(raw: string): string | null {
  const s = raw.replace(/[\s\-().]/g, '');
  const m = /^(?:\+94|0094|94|0)?(7\d{8})$/.exec(s);
  return m ? `+94${m[1]}` : null;
}

/** +94771234567 -> "077 123 4567" (how shoppers write it). */
export const toLocal = (e164: string) => {
  const m = /^\+94(\d{2})(\d{3})(\d{4})$/.exec(e164);
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : e164;
};

/** "Asha Perera" -> Asha / Perera; a single word fills both (the contract needs a last name). */
export function splitName(full: string): { firstName: string; lastName: string } {
  const [first = '', ...rest] = full.trim().split(/\s+/);
  return { firstName: first, lastName: rest.join(' ') || first };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** `billing`: also check the billing address (signed-in customers, DN-15). */
export function validate(v: CheckoutValues, opts: { billing?: boolean } = {}): CheckoutErrors {
  const e: CheckoutErrors = {};
  const e2 = checkout.errors;
  if (opts.billing) {
    if (!v.billLine1 || v.billLine1.length > LIMITS.line1) e.billLine1 = e2.line1;
    if (v.billLine2.length > LIMITS.line2) e.billLine2 = e2.line1;
    if (!v.billCity || v.billCity.length > LIMITS.city) e.billCity = e2.city;
    if (!districts.includes(v.billDistrict)) e.billDistrict = e2.district;
  }
  if (!v.name || v.name.length > LIMITS.name) e.name = e2.name;
  if (!toE164(v.mobile)) e.mobile = e2.mobile;
  // TODO(DC): email stays required while the ports contract needs it (receipts, PAYable). Pending the PAYable check on
  // whether it can be optional; the approved design had "Email (optional)".
  if (!v.email || v.email.length > LIMITS.email || !EMAIL.test(v.email)) e.email = e2.email;
  if (!v.line1 || v.line1.length > LIMITS.line1) e.line1 = e2.line1;
  if (v.line2.length > LIMITS.line2) e.line2 = e2.line1;
  if (!v.city || v.city.length > LIMITS.city) e.city = e2.city;
  if (!districts.includes(v.district)) e.district = e2.district;
  if (!v.payment) e.payment = e2.payment;
  if (v.notes.length > LIMITS.notes) e.notes = `Keep the note under ${LIMITS.notes} characters.`;
  return e;
}

/** The contract's contact from a checked form (`billing`: with the billing address, signed-in customers). */
export function toContact(v: CheckoutValues, opts: { billing?: boolean } = {}): Contact {
  return {
    ...splitName(v.name),
    email: v.email,
    phone: toE164(v.mobile)!,
    address: { line1: v.line1, line2: v.line2, city: v.city, postcode: '', area: v.district },
    ...(opts.billing ? { billingAddress: { name: v.name, line1: v.billLine1, line2: v.billLine2, city: v.billCity, postcode: '', area: v.billDistrict } } : {}),
    note: v.notes,
  };
}

/** The form's values from a contact kept in the session (coming back to checkout). */
export function fromContact(c: Contact): CheckoutValues {
  const ship = c.address ?? { line1: '', line2: '', city: '', postcode: '', area: '' }; // none: a pickup order
  return {
    name: c.lastName && c.lastName !== c.firstName ? `${c.firstName} ${c.lastName}` : c.firstName,
    mobile: toLocal(c.phone),
    email: c.email,
    line1: ship.line1,
    line2: ship.line2,
    city: ship.city,
    district: districts.includes(ship.area) ? ship.area : '',
    billLine1: c.billingAddress?.line1 ?? '',
    billLine2: c.billingAddress?.line2 ?? '',
    billCity: c.billingAddress?.city ?? '',
    billDistrict: c.billingAddress && districts.includes(c.billingAddress.area) ? c.billingAddress.area : '',
    sameAsBilling: !c.billingAddress || (!!c.address && same(c.billingAddress.line1, ship.line1) && same(c.billingAddress.line2, ship.line2)
      && same(c.billingAddress.city, ship.city) && c.billingAddress.area === ship.area),
    payment: 'payments_lk',
    notes: c.note,
  };
}

// ---- signed-in shoppers: the profile and saved addresses

/**
 * First visit for a signed-in shopper: contact from the profile (first and last name), the shipping address from the
 * default shipping address and the billing address from the default billing one ("same as billing" when they match).
 */
export function fromProfile(c: Customer, shipping: Address | null, billing: Address | null = shipping): CheckoutValues {
  let v = blankValues();
  v.name = [c.firstName, c.lastName].filter(Boolean).join(' ') || (c.name ?? '');
  v.mobile = c.phone ? toLocal(c.phone) : '';
  v.email = c.email;
  if (shipping) v = withAddress(v, shipping);
  if (billing) v = withBilling(v, billing);
  v.sameAsBilling = !shipping || !billing || shipping.id === billing.id;
  return v;
}

/** The form's values with a saved address in the billing fields. */
export const withBilling = (v: CheckoutValues, a: Address): CheckoutValues => ({
  ...v,
  billLine1: a.line1,
  billLine2: a.line2,
  billCity: a.city,
  billDistrict: districts.includes(a.district) ? a.district : '',
});

/** The form's values with a saved address in the delivery fields (contact fields stay as they are). */
export const withAddress = (v: CheckoutValues, a: Address): CheckoutValues => ({
  ...v,
  line1: a.line1,
  line2: a.line2,
  city: a.city,
  district: districts.includes(a.district) ? a.district : '',
});

const same = (x: string, y: string) => x.trim().replace(/\s+/g, ' ').toLowerCase() === y.trim().replace(/\s+/g, ' ').toLowerCase();

/** Is this the delivery address already saved as `a`? (Then "save this address" has nothing to add.) */
export const isSavedAddress = (a: Address, v: CheckoutValues) =>
  same(a.line1, v.line1) && same(a.line2, v.line2) && same(a.city, v.city) && a.district === v.district;

/** Is this the billing address already saved as `a`? */
export const isSavedBilling = (a: Address, v: CheckoutValues) =>
  same(a.line1, v.billLine1) && same(a.line2, v.billLine2) && same(a.city, v.billCity) && a.district === v.billDistrict;

/** The ports' address input from a checked checkout form (the shipping address). */
export const toSavedAddress = (v: CheckoutValues) => ({ name: v.name, phone: v.mobile, line1: v.line1, line2: v.line2, city: v.city, district: v.district });

/** The ports' address input for the billing address. */
export const toSavedBilling = (v: CheckoutValues) => ({ name: v.name, phone: v.mobile, line1: v.billLine1, line2: v.billLine2, city: v.billCity, district: v.billDistrict });

/** The payment return page: only the ports' "not found" means there is no such order; any other error is checked again. */
export const orderMissing = (err: unknown) => err instanceof PortsError && err.reason === 'not_found';
