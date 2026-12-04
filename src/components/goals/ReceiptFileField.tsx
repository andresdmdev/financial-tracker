import { useRef } from 'react';
import { PaperclipIcon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/forms/Field';

interface Props {
  file: File | null;
  onChange: (file: File | null) => void;
  disabled?: boolean;
}

/**
 * Optional "Recibo" field for the movement forms. Only picks the file; the
 * form uploads it after the movement is saved, because a receipt needs the
 * movement's id for its storage path.
 *
 * `accept` lets a phone offer the camera or the gallery directly. Images are
 * compressed at upload time, so a large photo is fine to pick here.
 */
export default function ReceiptFileField({ file, onChange, disabled = false }: Props): React.ReactElement {
  const input = useRef<HTMLInputElement>(null);

  return (
    <Field label="Recibo (opcional)" hint="Foto o PDF. Las fotos se comprimen antes de subirlas.">
      <input
        ref={input}
        type="file"
        accept="image/*,application/pdf"
        className="hidden"
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.files?.[0] ?? null);
          event.target.value = '';
        }}
      />
      {file === null ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => input.current?.click()}
          className="gap-1.5"
        >
          <PaperclipIcon className="size-4" aria-hidden="true" />
          Adjuntar recibo
        </Button>
      ) : (
        <div className="flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm">
          <PaperclipIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{file.name}</span>
          <button
            type="button"
            aria-label="Quitar recibo"
            disabled={disabled}
            onClick={() => onChange(null)}
            className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <XIcon className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </Field>
  );
}
