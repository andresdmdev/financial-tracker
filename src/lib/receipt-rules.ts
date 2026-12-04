/**
 * Receipt constraints shared by the browser and the API. They mirror the
 * `receipts` bucket settings and the `transaction_receipts` checks, so a file
 * the server would refuse is turned away before any upload starts.
 */

export const RECEIPT_MIME_TYPES = [
  'image/webp',
  'image/jpeg',
  'image/png',
  'application/pdf',
] as const;

export type ReceiptMimeType = (typeof RECEIPT_MIME_TYPES)[number];

/** 5 MB, the bucket's `file_size_limit`. */
export const RECEIPT_MAX_BYTES: number = 5 * 1024 * 1024;

/** A receipt as the goal page shows it, with a short-lived signed URL. */
export interface Receipt {
  id: string;
  transactionId: string;
  mimeType: string;
  sizeBytes: number;
  createdByName: string | null;
  createdAt: string;
  url: string | null;
}

/**
 * File extension stored in the object path, derived from the MIME type rather
 * than the user's file name.
 */
export function receiptExtension(mime: ReceiptMimeType): string {
  return { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' }[
    mime
  ];
}

/**
 * Formats a byte count as `340 KB` or `3,4 MB` for the space-used line.
 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString('es-VE', { maximumFractionDigits: 1 })} MB`;
}
