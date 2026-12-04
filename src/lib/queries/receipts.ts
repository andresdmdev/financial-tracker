import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import type { Receipt } from '@/lib/receipt-rules';

/**
 * Reads of the receipts attached to a goal's movements.
 */

type Client = SupabaseClient<Database>;

const SIGNED_URL_SECONDS = 60 * 60;

export interface GoalReceipts {
  byTransaction: Record<string, Receipt[]>;
  totalCount: number;
  totalBytes: number;
}

/**
 * Every receipt of a goal grouped by movement, oldest first, each with a
 * signed URL valid for an hour. The bucket is private, so these URLs are the
 * only way the page can show a file; all of them are signed in one call.
 *
 * The totals feed the space-used line that keeps an eye on the 1 GB free-tier
 * Storage quota.
 */
export async function getGoalReceipts(supabase: Client, goalId: string): Promise<GoalReceipts> {
  const { data, error } = await supabase
    .from('transaction_receipts')
    .select('id, transaction_id, storage_path, mime_type, size_bytes, created_by_name, created_at')
    .eq('goal_id', goalId)
    .order('created_at', { ascending: true });

  if (error !== null) {
    throw new Error(`No se pudieron cargar los recibos: ${error.message}`);
  }

  const rows = data ?? [];
  const urls = new Map<string, string>();

  if (rows.length > 0) {
    const signed = await supabase.storage
      .from('receipts')
      .createSignedUrls(
        rows.map((row) => row.storage_path),
        SIGNED_URL_SECONDS,
      );
    for (const item of signed.data ?? []) {
      if (item.path !== null && item.signedUrl) urls.set(item.path, item.signedUrl);
    }
  }

  const byTransaction: Record<string, Receipt[]> = {};
  let totalBytes = 0;

  for (const row of rows) {
    totalBytes += row.size_bytes;
    (byTransaction[row.transaction_id] ??= []).push({
      id: row.id,
      transactionId: row.transaction_id,
      mimeType: row.mime_type,
      sizeBytes: row.size_bytes,
      createdByName: row.created_by_name,
      createdAt: row.created_at,
      url: urls.get(row.storage_path) ?? null,
    });
  }

  return { byTransaction, totalCount: rows.length, totalBytes };
}
