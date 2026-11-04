// From the SC-component library (src/features/order-note, ed69d92), wired to our ports layer.
// Changed: no demo/live mode or demo route; the note is read and saved through the site's ports layer when it supports
// order notes (`OrderNotePorts`), otherwise the field shows as unavailable; `endpoint` and `devTag` props added.

export type OrderNoteReply =
  | { ok: true; order_note: string | null }
  | { ok: false; reason: string; uncertain: boolean };

export type OrderNoteReadResult = OrderNoteReply;

export type OrderNoteValidation =
  | { ok: true; note: string | null }
  | { ok: false; reason: 'order_note_too_long' | 'order_note_not_sendable' | 'order_note_not_text'; message: string };

export interface OrderNoteFieldData {
  note: string;
  available: boolean;
  maxLength: number;
  message: string;
}

export interface OrderNoteFieldProps {
  id: string;
  data: OrderNoteFieldData;
  label?: string;
  /** The site's same-origin route for saving the note. */
  endpoint?: string;
  /** Dev tags: the site's tagger; nothing is printed when it is absent. */
  devTag?: (component: string) => string;
}

export type OrderNoteSaveResult =
  | { state: 'saved'; note: string | null }
  | { state: 'error' | 'uncertain'; message: string; invalid: boolean };

export interface OrderNoteSavedDetail {
  orderNote: string | null;
}

export interface OrderNoteRouteResult {
  status: number;
  body: OrderNoteReply;
}

/**
 * What order notes need from the ports layer. Our ports contract has no order note yet, so
 * both are optional: without them the field is shown as unavailable and saving is refused.
 */
export interface OrderNotePorts {
  getOrderNote?(ctx: { sessionId: string }): Promise<string | null>;
  setOrderNote?(ctx: { sessionId: string }, note: string | null): Promise<string | null>;
}
