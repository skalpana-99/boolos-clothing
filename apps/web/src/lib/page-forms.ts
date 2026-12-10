/*
 * The forms a Strapi page can hold (contact, track order). Each form posts to its own page with a hidden "form" field
 * naming it; the shop checks what was sent here. The fields and these checks are fixed in code; the words around them
 * are the block's.
 */
export type FormKind = 'contact' | 'track';
export interface FormState {
  kind: FormKind;
  values: Record<string, string>;
  errors: Record<string, string>;
  /** Contact: the message passed the checks. */
  sent?: boolean;
  /** Track: no order with that number and mobile. */
  notFound?: boolean;
  /** Track: the lookup failed for another reason (shown as an error). */
  problem?: string | null;
}

const MOBILE = /^\+?[\d\s()-]{7,20}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const field = (data: FormData, k: string, max: number) => String(data.get(k) ?? '').trim().slice(0, max);

// TODO(later step): sending is NOT wired yet. When it is, send the enquiry (email / ERP / CMS inbox) where `sent` is true.
export function checkContact(data: FormData): FormState {
  const values = { name: field(data, 'name', 200), mobile: field(data, 'mobile', 200), email: field(data, 'email', 200), message: field(data, 'message', 3000) };
  const errors: Record<string, string> = {};
  if (!values.name) errors.name = 'Please enter your name.';
  if (!MOBILE.test(values.mobile)) errors.mobile = 'Please enter a valid mobile number.';
  if (values.email && !EMAIL.test(values.email)) errors.email = 'Please enter a valid email address.';
  if (!values.message) errors.message = 'Please enter a message.';
  return { kind: 'contact', values, errors, sent: Object.keys(errors).length === 0 };
}

/** The order number and checkout mobile; the page looks the order up (ports trackOrder) when there are no errors. */
export function checkTrack(data: FormData): FormState {
  const values = { number: field(data, 'number', 40).toUpperCase(), mobile: field(data, 'mobile', 30) };
  const errors: Record<string, string> = {};
  if (!values.number) errors.number = 'Please enter your order number.';
  if (!MOBILE.test(values.mobile)) errors.mobile = 'Please enter the mobile number you used at checkout.';
  return { kind: 'track', values, errors };
}
