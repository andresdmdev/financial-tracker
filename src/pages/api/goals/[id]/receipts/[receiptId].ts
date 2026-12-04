import type { APIRoute } from 'astro';
import { fail, fromPostgrestError, json } from '@/lib/api';

/**
 * Deletes a receipt for real: the file first, then its row. Owner only, since
 * Storage objects sit outside database backups and a removed file cannot be
 * recovered; guests have no delete policy on either side.
 *
 * The file goes first so a failure never leaves a row pointing at nothing. If
 * the row delete then fails, the next attempt finds the file already gone,
 * which Storage treats as success.
 */
export const DELETE: APIRoute = async ({ params, locals }) => {
  if (locals.user === null) return fail('No autenticado', 401);
  if (locals.role !== 'owner') return fail('Solo el dueño puede eliminar recibos', 403);
  if (params.id === undefined || params.receiptId === undefined) {
    return fail('Falta el identificador');
  }

  const receipt = await locals.supabase
    .from('transaction_receipts')
    .select('id, storage_path')
    .eq('id', params.receiptId)
    .eq('goal_id', params.id)
    .maybeSingle();

  if (receipt.error !== null) return fromPostgrestError(receipt.error);
  if (receipt.data === null) return fail('El recibo no existe', 404);

  const removed = await locals.supabase.storage
    .from('receipts')
    .remove([receipt.data.storage_path]);
  if (removed.error !== null) {
    return fail(`No se pudo borrar el archivo: ${removed.error.message}`, 500);
  }

  const { error } = await locals.supabase
    .from('transaction_receipts')
    .delete()
    .eq('id', receipt.data.id);

  if (error !== null) return fromPostgrestError(error);
  return json({ id: receipt.data.id });
};
