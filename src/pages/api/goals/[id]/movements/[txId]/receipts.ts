import type { APIRoute } from 'astro';
import { fail, fromPostgrestError, json, parseBody } from '@/lib/api';
import { receiptRegisterSchema } from '@/lib/schemas';
import type { Receipt } from '@/lib/receipt-rules';

const SIGNED_URL_SECONDS = 60 * 60;

/**
 * Records a receipt whose file the browser has just uploaded.
 *
 * The path must sit under this goal and movement — the table's check
 * constraint says the same — and the row belongs to the goal's owner whoever
 * uploaded it; the trigger stamps the uploader and confirms the movement is on
 * the goal. If the row cannot be written, the file is removed so it does not
 * linger unindexed; for a guest that removal is refused by policy and the file
 * stays orphaned, which costs only space.
 */
export const POST: APIRoute = async ({ params, request, locals }) => {
  if (locals.user === null) return fail('No autenticado', 401);
  if (params.id === undefined || params.txId === undefined) return fail('Falta el identificador');

  const parsed = await parseBody(request, receiptRegisterSchema);
  if (!parsed.ok) return parsed.response;

  const { path, mime_type, size_bytes } = parsed.data;
  if (!path.startsWith(`${params.id}/${params.txId}/`)) {
    return fail('La ruta del recibo no corresponde a este movimiento');
  }

  const goal = await locals.supabase
    .from('savings_goals')
    .select('user_id')
    .eq('id', params.id)
    .maybeSingle();

  if (goal.error !== null) return fromPostgrestError(goal.error);
  if (goal.data === null) return fail('La meta no existe', 404);

  const { data, error } = await locals.supabase
    .from('transaction_receipts')
    .insert({
      user_id: goal.data.user_id,
      transaction_id: params.txId,
      goal_id: params.id,
      storage_path: path,
      mime_type,
      size_bytes,
    })
    .select('id, transaction_id, mime_type, size_bytes, created_by_name, created_at')
    .single();

  if (error !== null) {
    await locals.supabase.storage.from('receipts').remove([path]);
    return fromPostgrestError(error);
  }

  const signed = await locals.supabase.storage
    .from('receipts')
    .createSignedUrl(path, SIGNED_URL_SECONDS);

  const receipt: Receipt = {
    id: data.id,
    transactionId: data.transaction_id,
    mimeType: data.mime_type,
    sizeBytes: data.size_bytes,
    createdByName: data.created_by_name,
    createdAt: data.created_at,
    url: signed.data?.signedUrl ?? null,
  };
  return json(receipt, 201);
};
