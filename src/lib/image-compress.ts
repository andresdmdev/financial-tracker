import { RECEIPT_MIME_TYPES, type ReceiptMimeType } from '@/lib/receipt-rules';

/**
 * Browser-side shrinking of receipt photos before upload.
 *
 * The free Storage tier holds 1 GB and offers no server-side image
 * transformations, so a 4 MB phone photo is reduced here to a WebP of at most
 * 1600 px on its longest side — still legible for a receipt, usually 150–400
 * KB. PDFs and files that would not shrink are passed through untouched.
 */

const MAX_SIDE = 1600;
const QUALITY = 0.8;

export interface PreparedFile {
  blob: Blob;
  mimeType: ReceiptMimeType;
}

/**
 * Raised when a picked file is neither a supported image nor a PDF, or is an
 * image the browser cannot decode (an HEIC on desktop Chrome, typically).
 */
export class UnsupportedFileError extends Error {}

/**
 * Returns the file to upload and its final MIME type, compressing images.
 */
export async function prepareReceiptFile(file: File): Promise<PreparedFile> {
  if (file.type === 'application/pdf') return { blob: file, mimeType: 'application/pdf' };

  if (!file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name)) {
    throw new UnsupportedFileError('Solo se aceptan fotos o PDF');
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new UnsupportedFileError(
      'Este navegador no puede leer esa foto. Conviértela a JPG o tómala de nuevo desde el teléfono.',
    );
  }

  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context === null) throw new UnsupportedFileError('No se pudo procesar la imagen');
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const compressed = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', QUALITY),
  );

  const originalAllowed = (RECEIPT_MIME_TYPES as readonly string[]).includes(file.type);
  if (compressed === null || compressed.type !== 'image/webp') {
    if (originalAllowed) return { blob: file, mimeType: file.type as ReceiptMimeType };
    throw new UnsupportedFileError('No se pudo convertir la imagen');
  }

  if (originalAllowed && compressed.size >= file.size) {
    return { blob: file, mimeType: file.type as ReceiptMimeType };
  }
  return { blob: compressed, mimeType: 'image/webp' };
}
