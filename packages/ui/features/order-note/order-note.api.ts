// From the SC-component library (order-note.api.ts). Browser-safe: only the site's same-origin route. Changed: the endpoint
// is passed in (no demo route).
import { isRecord } from '../add-to-cart/add-to-cart.api.ts';
import type { OrderNoteReply } from './order-note.types.ts';

export function parseNoteReply(body: unknown, status: number): OrderNoteReply {
  if (status >= 200 && status < 300 && isRecord(body) && body.ok === true
    && (body.order_note === null || typeof body.order_note === 'string')) {
    return { ok: true, order_note: body.order_note };
  }
  if (isRecord(body) && body.ok === false) return {
    ok: false,
    reason: typeof body.reason === 'string' ? body.reason : 'unavailable',
    uncertain: typeof body.uncertain === 'boolean' ? body.uncertain : status >= 500,
  };
  return { ok: false, reason: 'unconfirmed', uncertain: true };
}

export async function requestSaveNote(note: string | null, endpoint = '/api/cart/order-note', fetcher: typeof fetch = fetch): Promise<OrderNoteReply> {
  try {
    const response = await fetcher(endpoint, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ order_note: note }),
    });
    return parseNoteReply(await response.json(), response.status);
  } catch {
    return { ok: false, reason: 'unconfirmed', uncertain: true };
  }
}
