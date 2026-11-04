import { createHash, timingSafeEqual } from 'node:crypto';
import type { PaymentStart } from '../contract.ts';
import type { PaymentRequest, PaymentState } from '../core/backend.ts';

/*
 * A stand-in for the PAYable gateway, for local work, demos and QA only. It behaves like PAYable in the
 * ways that matter to the site:
 *   - the checkout page loads a script and calls window.payablePayment(payload);
 *   - the "hosted page" (served by the website under /mock-gateway/) lets you pay or decline;
 *   - the result arrives as a signed notice (like PAYable's notify call to the ERP), and only a verified
 *     notice counts. The return URL carries no result.
 * The signature uses SHA-512 over pipe-joined fields, like PAYable's checkValue, but with a local secret.
 */

export const MOCK_SDK_PATH = '/mock-gateway/sdk.js';
export const MOCK_PAY_PATH = '/mock-gateway/pay';

interface Attempt {
  req: PaymentRequest;
  amount: string;
  state: PaymentState;
}

export interface MockNotice {
  reference: string;
  amount: string;
  currency: string;
  statusCode: string; // "1" paid, "0" pending, anything else declined (PAYable's codes)
  transactionId: string;
  checkValue: string;
}

export class MockGateway {
  private attempts = new Map<string, Attempt>();
  private readonly secret: string;
  constructor(secret: string) {
    if (secret.length < 32) throw new Error('mock gateway secret must be at least 32 characters');
    this.secret = secret;
  }

  private check(fields: string[]): string {
    const tokenHash = createHash('sha512').update(this.secret).digest('hex').toUpperCase();
    return createHash('sha512').update([...fields, tokenHash].join('|')).digest('hex').toUpperCase();
  }

  initiate(req: PaymentRequest): PaymentStart {
    if (!/^[0-9a-f]{20}$/.test(req.reference)) throw new Error('payment reference must be 20 hex characters');
    const amount = (req.amountMinor / 100).toFixed(2);
    this.attempts.set(req.reference, {
      req,
      amount,
      state: { status: 'none', verified: false, amountMinor: null, currency: null, transactionId: null },
    });
    return {
      kind: 'sdk',
      sdkUrl: MOCK_SDK_PATH,
      fn: 'payablePayment',
      payload: {
        invoiceId: req.reference,
        amount,
        currencyCode: req.currency,
        returnUrl: req.returnUrl,
        orderDescription: req.description,
        customerEmail: req.customer.email,
        checkValue: this.check([req.reference, amount, req.currency]),
      },
    };
  }

  /** What the hosted page needs to show. Null if the reference is unknown or the payload was tampered with. */
  describe(reference: string, checkValue: string) {
    const a = this.attempts.get(reference);
    if (!a || !safeEqual(checkValue, this.check([reference, a.amount, a.req.currency]))) return null;
    return { reference, amount: a.amount, currency: a.req.currency, description: a.req.description, returnUrl: a.req.returnUrl };
  }

  /** Build the signed notice the hosted page sends when the tester clicks Pay or Decline. */
  makeNotice(reference: string, outcome: 'paid' | 'declined'): MockNotice | null {
    const a = this.attempts.get(reference);
    if (!a) return null;
    const statusCode = outcome === 'paid' ? '1' : '2';
    const transactionId = `MOCK-${reference.slice(0, 8)}-${Date.now().toString(36)}`;
    const fields = [reference, a.amount, a.req.currency, statusCode, transactionId];
    return { reference, amount: a.amount, currency: a.req.currency, statusCode, transactionId, checkValue: this.check(fields) };
  }

  /** Receive a notice (like os_ipg's ipg_notify). Unverified notices are recorded as nothing. */
  receive(n: MockNotice): boolean {
    const a = this.attempts.get(n.reference);
    if (!a) return false;
    const ok = safeEqual(n.checkValue, this.check([n.reference, n.amount, n.currency, n.statusCode, n.transactionId]));
    if (!ok || n.amount !== a.amount || n.currency !== a.req.currency) return false;
    if (a.state.status === 'paid') return true; // paid is final
    a.state = {
      status: n.statusCode === '1' ? 'paid' : n.statusCode === '0' ? 'pending' : 'declined',
      verified: true,
      amountMinor: Math.round(Number(n.amount) * 100),
      currency: n.currency,
      transactionId: n.transactionId,
    };
    return true;
  }

  status(reference: string): PaymentState {
    return structuredClone(this.attempts.get(reference)?.state ?? { status: 'none', verified: false, amountMinor: null, currency: null, transactionId: null });
  }
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The script the checkout page loads. It opens the mock hosted page, like PAYable's SDK opens PAYable's. */
export const MOCK_SDK_SOURCE = `/* Mock PAYable SDK: local and demo use only. */
window.payablePayment = function (payload) {
  var q = new URLSearchParams({ ref: payload.invoiceId, cv: payload.checkValue });
  window.location.assign(${JSON.stringify(MOCK_PAY_PATH)} + '?' + q.toString());
  return Promise.resolve({ status: 'opened' });
};
`;
