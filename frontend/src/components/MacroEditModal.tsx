import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { api, type MacroDto } from '../lib/api';
import ConfirmDialog from './ui/ConfirmDialog';
import ImageThumbnailEditor, {
  parseServerCrop,
  type CropRect,
} from './ImageThumbnailEditor';
import { buttonClassName } from './ui/buttonStyles';
import { cropToJson } from '../lib/imageCrop';

const MODAL_FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface Props {
  mode: 'create' | 'edit';
  macroId?: number;
  initial?: Pick<MacroDto, 'name' | 'event_message'> | null;
  onClose: () => void;
  onSaved: (macro: MacroDto) => void;
  onDeleted?: (id: number) => void;
}

export default function MacroEditModal({
  mode,
  macroId,
  initial,
  onClose,
  onSaved,
  onDeleted,
}: Props) {
  const { t } = useTranslation('macros');
  const [loading, setLoading] = useState(mode === 'edit');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [name, setName] = useState(initial?.name ?? '');
  const [eventMessage, setEventMessage] = useState(initial?.event_message ?? '');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [thumbError, setThumbError] = useState<string | null>(null);

  const [thumbFile, setThumbFile] = useState<File | null>(null);
  const [previewSrc, setPreviewSrc] = useState('');
  const [crop, setCrop] = useState<CropRect | null>(null);
  const [pendingServerCrop, setPendingServerCrop] = useState<CropRect | null>(null);
  const [hadExistingThumbnail, setHadExistingThumbnail] = useState(false);
  const [removeThumbnail, setRemoveThumbnail] = useState(false);
  const [initialCropJson, setInitialCropJson] = useState<string | null>(null);

  const nameRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const saveRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (mode !== 'edit' || macroId == null) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    void api
      .getMacro(macroId)
      .then((detail) => {
        if (cancelled) return;
        setName(detail.name);
        setEventMessage(detail.event_message);
        setInitialCropJson(detail.thumbnail_crop_meta ?? null);
        const imageUrl =
          detail.thumbnail_original_url ?? detail.thumbnail_cropped_url ?? '';
        if (imageUrl) {
          setHadExistingThumbnail(true);
          setPreviewSrc(imageUrl);
          setPendingServerCrop(parseServerCrop(detail.thumbnail_crop_meta));
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [macroId, mode]);

  useEffect(() => {
    return () => {
      if (previewSrc.startsWith('blob:')) {
        URL.revokeObjectURL(previewSrc);
      }
    };
  }, [previewSrc]);

  const handleRemoveImage = () => {
    if (previewSrc.startsWith('blob:')) {
      URL.revokeObjectURL(previewSrc);
    }
    setPreviewSrc('');
    setThumbFile(null);
    setCrop(null);
    setPendingServerCrop(null);
    setRemoveThumbnail(hadExistingThumbnail);
    setThumbError(null);
  };

  const handleFileChange = (file: File | null) => {
    setThumbFile(file);
    if (file) setRemoveThumbnail(false);
  };

  const save = useCallback(async () => {
    if (saving || deleting) return;
    const trimmedName = name.trim();
    const trimmedEvent = eventMessage.trim();
    if (!trimmedName) {
      setError(t('modal.errors.nameRequired'));
      return;
    }
    if (!trimmedEvent) {
      setError(t('modal.errors.eventRequired'));
      return;
    }
    if (previewSrc && !crop) {
      setError(t('modal.errors.waitImage'));
      return;
    }

    setError(null);
    setSaving(true);
    try {
      const form = new FormData();
      form.append('name', trimmedName);
      form.append('event_message', trimmedEvent);

      if (removeThumbnail) {
        form.append('remove_thumbnail', '1');
      } else if (thumbFile) {
        form.append('thumbnail', thumbFile);
        if (crop) form.append('thumbnail_crop_meta', cropToJson(crop));
      } else if (crop && hadExistingThumbnail && !removeThumbnail) {
        const cropJson = cropToJson(crop);
        if (cropJson !== initialCropJson) {
          form.append('thumbnail_crop_meta', cropJson);
        }
      }

      const saved =
        mode === 'create'
          ? await api.createMacro(form)
          : await api.updateMacro(macroId!, form);
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }, [
    crop,
    deleting,
    eventMessage,
    hadExistingThumbnail,
    initialCropJson,
    macroId,
    mode,
    name,
    onClose,
    onSaved,
    previewSrc,
    removeThumbnail,
    saving,
    t,
    thumbFile,
  ]);

  const remove = useCallback(async () => {
    if (mode !== 'edit' || macroId == null || saving || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      await api.deleteMacro(macroId);
      onDeleted?.(macroId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setConfirmDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  }, [deleting, macroId, mode, onClose, onDeleted, saving]);

  saveRef.current = () => void save();
  const busy = saving || deleting;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (confirmDeleteOpen) return;
      if (event.key === 'Escape') {
        if (!busy) onClose();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        saveRef.current();
        return;
      }
      if (event.key !== 'Tab') return;

      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE),
      );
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
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, confirmDeleteOpen, onClose]);

  useEffect(() => {
    if (!loading) {
      nameRef.current?.focus();
      nameRef.current?.select();
    }
  }, [loading]);

  return (
    <>
      {createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-macro-title"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-3 sm:p-4"
        >
          <div
            ref={dialogRef}
            className="flex max-h-[min(100dvh-1.5rem,40rem)] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-surface/70 bg-bg-soft shadow-2xl"
          >
            <div className="shrink-0 border-b border-surface/50 px-4 py-3.5 sm:px-5">
              <h2 id="edit-macro-title" className="text-lg font-semibold tracking-tight text-text">
                {mode === 'create' ? t('modal.createTitle') : t('modal.editTitle')}
              </h2>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
              {loading ? (
                <p className="text-sm text-text-muted">{t('modal.loading')}</p>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-3">
                    <div>
                      <label htmlFor="edit-macro-name" className="block text-sm font-medium">
                        {t('modal.nameLabel')}
                      </label>
                      <input
                        ref={nameRef}
                        id="edit-macro-name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        disabled={busy}
                        className="mt-1 w-full rounded-lg border border-surface/70 bg-bg px-3 py-2 text-sm text-text outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-50"
                      />
                    </div>

                    <div>
                      <label htmlFor="edit-macro-event" className="block text-sm font-medium">
                        {t('modal.eventLabel')}
                      </label>
                      <input
                        id="edit-macro-event"
                        value={eventMessage}
                        onChange={(e) => setEventMessage(e.target.value)}
                        disabled={busy}
                        spellCheck={false}
                        className="mt-1 w-full rounded-lg border border-surface/70 bg-bg px-3 py-2 font-mono text-sm text-text outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-50"
                        placeholder={t('modal.eventPlaceholder')}
                      />
                    </div>
                  </div>

                  <ImageThumbnailEditor
                    previewSrc={previewSrc}
                    crop={crop}
                    onPreviewSrcChange={setPreviewSrc}
                    onCropChange={setCrop}
                    onFileChange={handleFileChange}
                    pendingServerCrop={pendingServerCrop}
                    onPendingServerCropChange={setPendingServerCrop}
                    inputId="edit-macro-thumb"
                    label={t('modal.thumbnailLabel')}
                    showRemove={Boolean(previewSrc)}
                    onRemove={handleRemoveImage}
                    error={thumbError}
                    onError={setThumbError}
                    compact
                  />
                </div>
              )}

              {error ? (
                <p role="alert" className="mt-3 text-sm text-red-300">
                  {error}
                </p>
              ) : null}
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-surface/50 px-4 py-3 sm:px-5">
              {mode === 'edit' ? (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(true)}
                  disabled={busy || loading}
                  className={buttonClassName({ variant: 'danger', size: 'sm' })}
                >
                  {deleting ? t('modal.deleting') : t('modal.delete')}
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={busy}
                  className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                >
                  {t('modal.cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => void save()}
                  title={t('modal.saveHint')}
                  disabled={busy || loading}
                  className={buttonClassName({ variant: 'primary', size: 'sm' })}
                >
                  {saving ? t('modal.saving') : t('modal.save')}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {confirmDeleteOpen ? (
        <ConfirmDialog
          title={t('delete.title')}
          description={t('delete.description', { name: initial?.name ?? name })}
          confirmLabel={t('delete.confirm')}
          cancelLabel={t('delete.cancel')}
          busyLabel={t('delete.deleting')}
          busy={deleting}
          onCancel={() => {
            if (!deleting) setConfirmDeleteOpen(false);
          }}
          onConfirm={() => void remove()}
        />
      ) : null}
    </>
  );
}
