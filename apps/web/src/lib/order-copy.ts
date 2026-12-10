/*
 * The words on the order page (order status and tracking). The ERP feed sends only a state code, dates and tracking
 * numbers; the words are website text, edited in Strapi ("Order page words", single type order-copy). Any field left
 * empty, or Strapi being down, uses the text below.
 */
export const ORDER_COPY = {
  // The order's own status, before the ERP reports progress.
  statusAwaitingPayment: 'Waiting for payment',
  statusPaid: 'Paid, being confirmed',
  statusConfirmed: 'Confirmed',
  statusDeclined: 'Payment declined',
  statusExpired: 'Timed out',
  statusNeedsReview: 'Being checked by our team',
  // The line under the status, before the ERP reports progress. The confirmed line names how the shop gets in touch.
  nextAwaitingPayment: "We're waiting for the payment to be confirmed. This page shows the latest state when you reload it.",
  nextPaid: "Your payment is in. We're confirming the order with our store now.",
  nextConfirmed: "Thank you. You'll get an email, a WhatsApp message or a call from us when your order is on its way. A receipt is on its way to your email.",
  nextDeclined: 'The payment did not go through and no money was taken. Your cart is still there to try again.',
  nextExpired: 'The payment timed out. Your cart is still there to try again.',
  nextNeedsReview: "We're checking your payment. Our team will contact you soon.",
  // Where the ERP has got to. Pickup orders use the "ready" and "collected" words.
  progressPlaced: 'Being prepared',
  progressShipped: 'On its way',
  progressReadyToCollect: 'Ready to collect',
  progressDelivered: 'Delivered',
  progressCollected: 'Collected',
  progressCancelled: 'Cancelled',
  progressReturned: 'Returned',
  progressRefunded: 'Refunded',
  // Put before a date, for example "Sent 4 November 2026".
  dateSent: 'Sent',
  dateReady: 'Ready',
  dateDelivered: 'Delivered',
  dateCollected: 'Collected',
  dateCancelled: 'Cancelled',
  dateRefunded: 'Refunded',
  // Tracking and payment lines. {amount} is replaced with the amount.
  courierFallback: 'Courier',
  trackingNumber: 'tracking number',
  partPaid: 'Part paid. {amount} still to pay.',
  toPay: '{amount} to pay.',
  // The thank-you part, shown once when the shopper arrives from checkout. {email} and {days} are filled in.
  thanksHeading: "Thank you for your order.",
  thanksSent: "Your order is placed. Updates about it go to {email}.",
  thanksNextHeading: "What happens next",
  thanksStep1: "We're preparing your order now.",
  thanksStep2: "We'll send your tracking details when the courier collects it.",
  thanksStep3: "It arrives at your address in about {days} working days.",
};

export type OrderCopy = typeof ORDER_COPY;

/** Strapi's words over the defaults: only non-empty strings count. */
export function orderCopy(fromCms: Partial<Record<keyof OrderCopy, unknown>> | null): OrderCopy {
  const out = { ...ORDER_COPY };
  for (const k of Object.keys(out) as (keyof OrderCopy)[]) {
    const v = fromCms?.[k];
    if (typeof v === 'string' && v.trim()) out[k] = v.trim();
  }
  return out;
}
