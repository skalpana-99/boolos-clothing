import type { APIRoute } from 'astro';
import { saveNoteRoute } from '@surge/ui/features/order-note/order-note.server.ts';
import { previewNotePorts } from '../../../lib/library-preview.ts';
import { shopper } from '../../../lib/session.ts';
import { env } from '../../../lib/env.ts';

/** /library preview only: saves the note in this server's memory (lib/library-preview.ts). 404 on live. */
export const POST: APIRoute = async ({ request, cookies }) => {
  if (env.appEnv === 'live') return new Response('Not found', { status: 404 });
  const result = await saveNoteRoute(request, previewNotePorts, shopper(cookies));
  return new Response(JSON.stringify(result.body), { status: result.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
};
