/*
 * Preview-only stand-ins for the /library page, for components whose backend our ports layer does not have yet.
 * Kept in this server's memory, per shopper session, lost on restart, never sent to the ERP. Never used on live
 * (the /library page and its preview routes answer 404 there).
 */
import type { OrderNotePorts } from '@surge/ui/features/order-note/order-note.types.ts';

const notes = new Map<string, string | null>();

/** Order notes: a note per session, so OrderNote can be tried on /library. */
export const previewNotePorts: Required<OrderNotePorts> = {
  async getOrderNote(ctx) {
    return notes.get(ctx.sessionId) ?? null;
  },
  async setOrderNote(ctx, note) {
    if (notes.size > 1000) notes.clear(); // a preview store, not a database
    notes.set(ctx.sessionId, note);
    return note;
  },
};
