import { useRef, useState } from 'react';
import { FileTextIcon, PaperclipIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { formatBytes, type Receipt } from '@/lib/receipt-rules';
import { uploadReceipt } from '@/lib/upload-receipt';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface Props {
  goalId: string;
  transactionId: string;
  title: string;
  initialReceipts: Receipt[];
  canDelete: boolean;
  goalTotal: { count: number; bytes: number };
}

/**
 * The receipts of one goal movement: a small paperclip button with the count,
 * opening a dialog with the files as a grid, an upload button and, for the
 * owner, deletion.
 *
 * Images open full size in a new tab through their signed URL, which is the
 * simplest viewer that works on every phone; PDFs show as an icon card. The
 * footer line reports how much the goal's receipts weigh, to keep an eye on
 * the 1 GB free Storage quota.
 */
export default function MovementReceipts({
  goalId,
  transactionId,
  title,
  initialReceipts,
  canDelete,
  goalTotal,
}: Props): React.ReactElement {
  const [receipts, setReceipts] = useState<Receipt[]>(initialReceipts);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Receipt | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [extra, setExtra] = useState({ count: 0, bytes: 0 });
  const input = useRef<HTMLInputElement>(null);

  const upload = async (files: FileList | null): Promise<void> => {
    if (files === null || files.length === 0) return;
    setUploading(true);
    setError(null);
    for (const file of Array.from(files)) {
      try {
        const receipt = await uploadReceipt(goalId, transactionId, file);
        setReceipts((previous) => [...previous, receipt]);
        setExtra((previous) => ({
          count: previous.count + 1,
          bytes: previous.bytes + receipt.sizeBytes,
        }));
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'No se pudo subir el recibo');
        break;
      }
    }
    setUploading(false);
  };

  const remove = async (receipt: Receipt): Promise<void> => {
    setDeleting(true);
    setError(null);
    const response = await fetch(`/api/goals/${goalId}/receipts/${receipt.id}`, {
      method: 'DELETE',
    });
    setDeleting(false);
    setRemoving(null);
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      setError(body?.error ?? 'No se pudo eliminar el recibo');
      return;
    }
    setReceipts((previous) => previous.filter((item) => item.id !== receipt.id));
    setExtra((previous) => ({
      count: previous.count - 1,
      bytes: previous.bytes - receipt.sizeBytes,
    }));
  };

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className={cn(
            'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs transition-colors',
            receipts.length > 0
              ? 'border-primary/25 bg-primary/8 font-medium text-primary hover:bg-primary/14'
              : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground',
          )}
          aria-label={receipts.length > 0 ? `Ver ${receipts.length} recibos` : 'Adjuntar recibo'}
        >
          <PaperclipIcon className="size-3.5" aria-hidden="true" />
          {receipts.length > 0 ? receipts.length : 'Recibo'}
        </button>
      </DialogTrigger>

      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Recibos</DialogTitle>
          <DialogDescription>{title}</DialogDescription>
        </DialogHeader>

        {error !== null && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {receipts.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
            Este movimiento no tiene recibos todavía.
          </p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {receipts.map((receipt) => (
              <li key={receipt.id} className="group relative">
                <a
                  href={receipt.url ?? undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block aspect-[3/4] overflow-hidden rounded-lg border border-border bg-muted"
                >
                  {receipt.mimeType === 'application/pdf' ? (
                    <span className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
                      <FileTextIcon className="size-8" aria-hidden="true" />
                      <span className="text-xs">PDF</span>
                    </span>
                  ) : receipt.url === null ? (
                    <span className="flex h-full items-center justify-center text-xs text-muted-foreground">
                      No disponible
                    </span>
                  ) : (
                    <img
                      src={receipt.url}
                      alt="Recibo"
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  )}
                </a>
                <p className="mt-1 truncate text-[11px] text-muted-foreground">
                  {receipt.createdByName ?? 'Sin autor'} · {formatBytes(receipt.sizeBytes)}
                </p>
                {canDelete && (
                  <button
                    type="button"
                    aria-label="Eliminar recibo"
                    onClick={() => setRemoving(receipt)}
                    className="absolute top-1.5 right-1.5 rounded-md bg-card/90 p-1 text-muted-foreground shadow-sm transition-colors hover:text-destructive"
                  >
                    <Trash2Icon className="size-4" aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        <input
          ref={input}
          type="file"
          accept="image/*,application/pdf"
          multiple
          className="hidden"
          onChange={(event) => {
            void upload(event.target.files);
            event.target.value = '';
          }}
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            Recibos de esta meta: {goalTotal.count + extra.count} ·{' '}
            {formatBytes(Math.max(0, goalTotal.bytes + extra.bytes))}
          </p>
          <Button
            size="sm"
            disabled={uploading}
            onClick={() => input.current?.click()}
            className="gap-1.5"
          >
            <PlusIcon className="size-4" aria-hidden="true" />
            {uploading ? 'Subiendo…' : 'Agregar recibo'}
          </Button>
        </div>

        <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>¿Eliminar este recibo?</AlertDialogTitle>
              <AlertDialogDescription>
                El archivo se borra de verdad para liberar espacio. No se puede recuperar.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                disabled={deleting}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={(event) => {
                  event.preventDefault();
                  if (removing !== null) void remove(removing);
                }}
              >
                {deleting ? 'Eliminando…' : 'Eliminar recibo'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
