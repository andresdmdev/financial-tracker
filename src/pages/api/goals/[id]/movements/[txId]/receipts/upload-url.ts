import type { APIRoute } from 'astro';
import { fail, fromPostgrestError, json, parseBody } from '@/lib/api';
import { receiptUploadSchema } from '@/lib/schemas';
import { receiptExtension } from '@/lib/receipt-rules';

/**
 * Signs a one-off upload URL for a receipt on a goal movement.
 *
 * The file itself never reaches this server — Vercel caps request bodies at
 * 4.5 MB — so the browser PUTs it straight to Storage with the returned URL.
 * The URL is signed with the caller's own session, so the `receipts_*_insert`
 * policies on `storage.objects` decide whether it may exist at all: a guest
 * can only sign paths under a goal shared with it.
 */
export const POST: APIRoute = async ({ params, request, locals }) => {
  if (locals.user === null) return fail('No autenticado', 401);
  if (params.id === undefined || params.txId === undefined) return fail('Falta el identificador');

  const parsed = await parseBody(request, receiptUploadSchema);
  if (!parsed.ok) return parsed.response;

  const movement = await locals.supabase
    .from('transactions')
    .select('id')
    .eq('id', params.txId)
    .eq('goal_id', params.id)
    .maybeSingle();

  if (movement.error !== null) return fromPostgrestError(movement.error);
  if (movement.data === null) return fail('El movimiento no pertenece a esta meta', 404);

  const path = `${params.id}/${params.txId}/${crypto.randomUUID()}.${receiptExtension(parsed.data.mime_type)}`;
  const { data, error } = await locals.supabase.storage
    .from('receipts')
    .createSignedUploadUrl(path);

  if (error !== null) return fail(`No se pudo preparar la subida: ${error.message}`, 403);
  return json({ path: data.path, signedUrl: data.signedUrl });
};
