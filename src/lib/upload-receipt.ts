import { prepareReceiptFile } from '@/lib/image-compress';
import { RECEIPT_MAX_BYTES, type Receipt } from '@/lib/receipt-rules';

/**
 * The browser half of attaching a receipt: compress, ask the server for a
 * signed upload URL, PUT the file straight to Storage, then register it.
 *
 * The file never travels through the app's API (Vercel's 4.5 MB body cap), and
 * no Supabase client is needed here: the signed URL alone authorises the PUT.
 */
export async function uploadReceipt(
  goalId: string,
  transactionId: string,
  file: File,
): Promise<Receipt> {
  const { blob, mimeType } = await prepareReceiptFile(file);
  if (blob.size > RECEIPT_MAX_BYTES) {
    throw new Error('El archivo supera los 5 MB incluso después de comprimirlo');
  }

  const base = `/api/goals/${goalId}/movements/${transactionId}/receipts`;

  const signResponse = await fetch(`${base}/upload-url`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mime_type: mimeType, size_bytes: blob.size }),
  });
  const signed = (await signResponse.json().catch(() => null)) as
    | { path?: string; signedUrl?: string; error?: string }
    | null;
  if (!signResponse.ok || signed?.path === undefined || signed.signedUrl === undefined) {
    throw new Error(signed?.error ?? 'No se pudo preparar la subida');
  }

  const put = await fetch(signed.signedUrl, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType, 'x-upsert': 'false' },
    body: blob,
  });
  if (!put.ok) {
    throw new Error('No se pudo subir el archivo. Revisa tu conexión e inténtalo de nuevo.');
  }

  const registerResponse = await fetch(base, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: signed.path, mime_type: mimeType, size_bytes: blob.size }),
  });
  const receipt = (await registerResponse.json().catch(() => null)) as
    | (Receipt & { error?: string })
    | null;
  if (!registerResponse.ok || receipt === null) {
    throw new Error(receipt?.error ?? 'El archivo se subió pero no se pudo registrar');
  }
  return receipt;
}
