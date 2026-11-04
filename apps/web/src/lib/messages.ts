import { PortsError, type PortsReason } from '@surge/ports';

/*
 * Errors travel between pages as a reason CODE in the query string (?error=out_of_stock), never as free
 * text, so nobody can put their own words on our pages with a crafted link.
 */
const MESSAGES: Record<PortsReason | 'unknown' | 'address_missing_billing' | 'address_missing_shipping', string> = {
  invalid_input: 'Some details are not right. Please check the form.',
  not_found: 'We could not find that.',
  not_purchasable: "That product can't be bought right now.",
  cart_full: 'Your basket is full.',
  cart_closed: 'This basket is being paid for. Finish that payment, or wait a few minutes and try again.',
  cart_empty: 'Your basket is empty.',
  contact_missing: 'Please fill in your details.',
  fulfilment_missing: 'Please choose delivery or pickup.',
  out_of_stock: 'Something in your basket has just sold out. Please check your basket.',
  quote_expired: 'The price check ran out. Please review your order again.',
  quote_mismatch: 'Your basket or details changed. Please review your order again.',
  payment_declined: 'The payment was declined. You can try again.',
  forbidden: 'Please try again.',
  sign_in_disabled: 'This shop uses guest checkout.',
  code_invalid: 'That code is not right, or it has run out.',
  too_many_tries: 'Too many tries. Ask for a new code.',
  login_invalid: 'That email or password is not right.',
  account_exists: 'An account with these details already exists. Sign in, or reset your password.',
  token_invalid: 'This link has run out or was already used. Ask for a new one.',
  address_book_full: 'Your address book is full. Remove an address to add another.',
  email_unverified: 'Please confirm your email first. Open the link we sent you, or ask for a new one.',
  address_missing: 'Please add a billing and a shipping address.',
  // address_missing names the missing address (field 'billing' or 'shipping'), so the shopper is told only that one.
  address_missing_billing: 'Please add a billing address.',
  address_missing_shipping: 'Please add a shipping address.',
  erp_unreachable: 'The shop is busy right now. Please try again in a minute.',
  erp_refused: 'The shop could not accept this. Please contact us.',
  unknown: 'Something went wrong. Please try again.',
};

export const messageFor = (code: string | null) => (code ? MESSAGES[code as keyof typeof MESSAGES] ?? MESSAGES.unknown : null);

export const reasonOf = (err: unknown): PortsReason | 'unknown' => {
  if (err instanceof PortsError) return err.reason;
  console.error('[shop] unexpected error', err);
  return 'unknown';
};

/** The message code for an error: the reason, or for address_missing the one address that is missing. */
export const codeOf = (err: unknown): keyof typeof MESSAGES => {
  const reason = reasonOf(err);
  const field = err instanceof PortsError ? err.field : undefined;
  return reason === 'address_missing' && (field === 'billing' || field === 'shipping') ? `${reason}_${field}` : reason;
};

/** Redirect back to `path` with an error code. */
export const backWithError = (path: string, err: unknown) => {
  const url = new URL(path, 'http://x');
  url.searchParams.set('error', codeOf(err));
  return new Response(null, { status: 303, headers: { location: url.pathname + url.search } });
};

export const redirect = (path: string) => new Response(null, { status: 303, headers: { location: path } });
