import { useEffect, useId, useRef, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { buttonClassName } from './buttonStyles';

interface Props {
  title: string;
  description?: string;
  children: ReactNode;
  submitLabel: string;
  busyLabel?: string;
  cancelLabel: string;
  busy?: boolean;
  submitDisabled?: boolean;
  onCancel: () => void;
  onSubmit: () => void;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Shared short form modal following docs/ui-patterns.md. */
export default function ShortFormDialog({
  title,
  description,
  children,
  submitLabel,
  busyLabel,
  cancelLabel,
  busy = false,
  submitDisabled = false,
  onCancel,
  onSubmit,
}: Props) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    const first = dialog?.querySelector<HTMLElement>('input, select, textarea');
    first?.focus();
    if (first instanceof HTMLInputElement) first.select();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!busy) onCancel();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [busy, onCancel]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!busy && !submitDisabled) onSubmit();
  };

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        disabled={busy}
        onClick={onCancel}
        className="absolute inset-0 cursor-default bg-black/70"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        className="relative max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl border border-surface/70 bg-bg-soft p-5 shadow-2xl"
      >
        <h2 id={titleId} className="text-lg font-semibold tracking-tight text-text">
          {title}
        </h2>
        {description ? (
          <p id={descriptionId} className="mt-1 text-sm leading-6 text-text-muted">
            {description}
          </p>
        ) : null}
        <form onSubmit={handleSubmit}>
          <div className="mt-4 space-y-3">{children}</div>
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className={buttonClassName({ variant: 'secondary', size: 'sm' })}
            >
              {cancelLabel}
            </button>
            <button
              type="submit"
              disabled={busy || submitDisabled}
              className={buttonClassName({ variant: 'primary', size: 'sm' })}
            >
              {busy && busyLabel ? busyLabel : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
