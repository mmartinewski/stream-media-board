import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { ChatCommandDto, ChatCommandIconsDto } from '../../lib/api';
import { api, ApiError } from '../../lib/api';
import { centeredSquare, type CropRect } from '../../lib/imageCrop';
import {
  defaultRewardIconSourceUrl,
  isBlobUrl,
  quantizeRgbaForPng,
  REWARD_ICON_MIME_TYPE,
  REWARD_ICON_QUANTIZATION_BITS,
  REWARD_ICON_TARGET_MAX_BYTES,
  rewardIconCornerRadius,
  TWITCH_REWARD_ICON_MAX_BYTES,
} from '../../lib/rewardIcons';
import SquareImageCropper from '../ui/SquareImageCropper';
import { buttonClassName } from '../ui/buttonStyles';

const ICON_SIZES = [28, 56, 112] as const;
type IconSize = (typeof ICON_SIZES)[number];
const MAX_SOURCE_BYTES = 15 * 1024 * 1024;
const VALID_SOURCE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

interface IconAsset {
  size: IconSize;
  blob: Blob;
  url: string;
  file: File;
}

interface Props {
  command: ChatCommandDto;
  onClose: () => void;
  onSaved: (icons: ChatCommandIconsDto, command?: ChatCommandDto | null) => void;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('image_load_failed'));
    image.src = src;
  });
}

function traceRoundedRect(
  context: CanvasRenderingContext2D,
  size: number,
  radius: number,
): void {
  const r = Math.min(radius, size / 2);
  context.beginPath();
  context.moveTo(r, 0);
  context.lineTo(size - r, 0);
  context.quadraticCurveTo(size, 0, size, r);
  context.lineTo(size, size - r);
  context.quadraticCurveTo(size, size, size - r, size);
  context.lineTo(r, size);
  context.quadraticCurveTo(0, size, 0, size - r);
  context.lineTo(0, r);
  context.quadraticCurveTo(0, 0, r, 0);
  context.closePath();
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error('png_encode_failed'))),
      REWARD_ICON_MIME_TYPE,
    );
  });
}

/**
 * Twitch rejects reward icons above 25 KB. Start with the truecolor PNG and,
 * only when needed, quantize RGB channels progressively (keeping alpha) until
 * the PNG fits comfortably under the Twitch limit.
 */
async function encodeIconPng(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
): Promise<Blob> {
  let smallest = await canvasToPngBlob(canvas);
  if (smallest.size <= REWARD_ICON_TARGET_MAX_BYTES) return smallest;
  const original = context.getImageData(0, 0, canvas.width, canvas.height);
  for (const bits of REWARD_ICON_QUANTIZATION_BITS) {
    const quantized = new ImageData(
      quantizeRgbaForPng(original.data, bits),
      original.width,
      original.height,
    );
    context.putImageData(quantized, 0, 0);
    const blob = await canvasToPngBlob(canvas);
    if (blob.size < smallest.size) smallest = blob;
    if (blob.size <= REWARD_ICON_TARGET_MAX_BYTES) return blob;
  }
  return smallest;
}

async function renderIconAsset(
  sourceUrl: string,
  crop: CropRect,
  size: IconSize,
  commandId: number,
): Promise<IconAsset> {
  const image = await loadImageElement(sourceUrl);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas_unavailable');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.clearRect(0, 0, size, size);
  context.save();
  traceRoundedRect(context, size, rewardIconCornerRadius(size));
  context.clip();
  context.drawImage(
    image,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    0,
    0,
    size,
    size,
  );
  context.restore();
  const blob = await encodeIconPng(canvas, context);
  const file = new File([blob], `command-${commandId}-icon-${size}.png`, {
    type: REWARD_ICON_MIME_TYPE,
  });
  return { size, blob, url: URL.createObjectURL(blob), file };
}

async function fetchLinkedIcons(
  icons: ChatCommandIconsDto,
  commandId: number,
): Promise<IconAsset[]> {
  return Promise.all(
    ICON_SIZES.map(async (size) => {
      const response = await fetch(icons.urls[size], { credentials: 'same-origin' });
      if (!response.ok) {
        throw new Error(`Could not load ${size}px icon (${response.status}).`);
      }
      const blob = await response.blob();
      const file = new File([blob], `command-${commandId}-icon-${size}.png`, {
        type: REWARD_ICON_MIME_TYPE,
      });
      return { size, blob, url: URL.createObjectURL(blob), file };
    }),
  );
}

export default function RewardIconGenerator({ command, onClose, onSaved }: Props) {
  const { t, i18n } = useTranslation('chatCommands');
  const locale = i18n.resolvedLanguage || i18n.language;
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const generatedRef = useRef<IconAsset[]>([]);
  const linkedRef = useRef<IconAsset[]>([]);
  const dragDepthRef = useRef(0);
  const internalDragRef = useRef(false);

  const initialDefaultSourceRef = useRef(
    command.icons ? null : defaultRewardIconSourceUrl(command),
  );
  const [sourceUrl, setSourceUrl] = useState<string | null>(
    initialDefaultSourceRef.current,
  );
  const [usingDefaultSource, setUsingDefaultSource] = useState(
    initialDefaultSourceRef.current !== null,
  );
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [crop, setCrop] = useState<CropRect | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [generated, setGenerated] = useState<IconAsset[]>([]);
  const [generating, setGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [linked, setLinked] = useState<IconAsset[]>([]);
  const [linkedLoading, setLinkedLoading] = useState(false);
  const [linkedError, setLinkedError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const revokeAssets = useCallback((assets: IconAsset[]) => {
    for (const asset of assets) URL.revokeObjectURL(asset.url);
  }, []);

  const replaceGenerated = useCallback(
    (assets: IconAsset[]) => {
      revokeAssets(generatedRef.current);
      generatedRef.current = assets;
      setGenerated(assets);
    },
    [revokeAssets],
  );

  const replaceLinked = useCallback(
    (assets: IconAsset[]) => {
      revokeAssets(linkedRef.current);
      linkedRef.current = assets;
      setLinked(assets);
    },
    [revokeAssets],
  );

  useEffect(() => {
    const previousUrl = sourceUrl;
    return () => {
      if (isBlobUrl(previousUrl)) URL.revokeObjectURL(previousUrl);
    };
  }, [sourceUrl]);

  useEffect(() => {
    let cancelled = false;
    if (!command.icons) {
      replaceLinked([]);
      setLinkedError(null);
      setLinkedLoading(false);
      return;
    }
    setLinkedLoading(true);
    setLinkedError(null);
    void fetchLinkedIcons(command.icons, command.id)
      .then((assets) => {
        if (cancelled) {
          revokeAssets(assets);
          return;
        }
        replaceLinked(assets);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLinkedError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLinkedLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [command.id, command.icons, replaceLinked, revokeAssets]);

  useEffect(
    () => () => {
      revokeAssets(generatedRef.current);
      revokeAssets(linkedRef.current);
    },
    [revokeAssets],
  );

  useEffect(() => {
    if (!sourceUrl || !crop || !natural) {
      setGenerating(false);
      return;
    }
    let cancelled = false;
    setGenerating(true);
    setGenerationError(null);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const assets = await Promise.all(
            ICON_SIZES.map((size) => renderIconAsset(sourceUrl, crop, size, command.id)),
          );
          if (cancelled) {
            revokeAssets(assets);
            return;
          }
          replaceGenerated(assets);
        } catch (err) {
          if (!cancelled) {
            setGenerationError(err instanceof Error ? err.message : String(err));
          }
        } finally {
          if (!cancelled) setGenerating(false);
        }
      })();
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [command.id, crop, natural, replaceGenerated, revokeAssets, sourceUrl]);

  const handleClose = useCallback(() => {
    if (saving) return;
    onClose();
  }, [onClose, saving]);

  useEffect(() => {
    const first = dialogRef.current?.querySelector<HTMLElement>('button:not([disabled])');
    first?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), a[href], [role="button"], [tabindex]:not([tabindex="-1"])',
        ),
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
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [handleClose]);

  const applySourceFile = useCallback(
    (file: File) => {
      const validType = VALID_SOURCE_TYPES.has(file.type.toLowerCase());
      if (!validType || file.size > MAX_SOURCE_BYTES) {
        setFileError(t('iconGenerator.invalidFile'));
        return;
      }
      setFileError(null);
      setSaveError(null);
      setSourceUrl((previous) => {
        if (isBlobUrl(previous)) URL.revokeObjectURL(previous);
        return URL.createObjectURL(file);
      });
      setUsingDefaultSource(false);
      setNatural(null);
      setCrop(null);
      replaceGenerated([]);
      setGenerating(false);
      setGenerationError(null);
    },
    [replaceGenerated, t],
  );

  const handleFiles = useCallback(
    (files: FileList | null) => {
      const file = files?.[0];
      if (file) applySourceFile(file);
    },
    [applySourceFile],
  );

  const hasFileDrag = (event: DragEvent<HTMLElement>) =>
    Array.from(event.dataTransfer.types).includes('Files');

  const handleModalDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (saving || internalDragRef.current || !hasFileDrag(event)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragActive(true);
  };

  const handleModalDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (saving || internalDragRef.current || !hasFileDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setDragActive(true);
  };

  const handleModalDragLeave = () => {
    if (internalDragRef.current) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  };

  const handleModalDrop = (event: DragEvent<HTMLDivElement>) => {
    if (internalDragRef.current) {
      event.preventDefault();
      return;
    }
    if (!hasFileDrag(event)) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    if (saving) return;
    handleFiles(event.dataTransfer.files);
  };

  const handleDropzoneKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInputRef.current?.click();
    }
  };

  const handleDragStart = (event: DragEvent<HTMLImageElement>, asset: IconAsset) => {
    internalDragRef.current = true;
    event.dataTransfer.effectAllowed = 'copy';
    let addedFile = false;
    try {
      event.dataTransfer.items.add(asset.file);
      addedFile = true;
    } catch {
      addedFile = false;
    }
    if (!addedFile) {
      event.dataTransfer.setData('text/uri-list', asset.url);
      event.dataTransfer.setData('text/plain', asset.url);
    }
  };

  const handleDragEnd = () => {
    internalDragRef.current = false;
    dragDepthRef.current = 0;
    setDragActive(false);
  };

  const handleSave = async () => {
    if (generated.length !== ICON_SIZES.length || saving) return;
    const bySize = new Map(generated.map((asset) => [asset.size, asset]));
    const form = new FormData();
    for (const size of ICON_SIZES) {
      const asset = bySize.get(size);
      if (!asset) return;
      form.append(`icon_${size}`, asset.blob, asset.file.name);
    }
    setSaving(true);
    setSaveError(null);
    try {
      const response = await api.saveChatCommandIcons(command.id, form);
      onSaved(response.icons, response.command);
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : err instanceof Error ? err.message : String(err);
      setSaveError(t('iconGenerator.saveError', { message }));
    } finally {
      setSaving(false);
    }
  };

  const assetsToShow = sourceUrl ? generated : linked;
  const showDropzone = !sourceUrl;
  const showPreviews = assetsToShow.length === ICON_SIZES.length;

  const renderAssets = (assets: IconAsset[]) => (
    <div className="grid gap-3 sm:grid-cols-3">
      {ICON_SIZES.map((size) => {
        const asset = assets.find((item) => item.size === size);
        if (!asset) return null;
        const fileKb = new Intl.NumberFormat(locale, {
          maximumFractionDigits: 1,
        }).format(asset.blob.size / 1024);
        const tooLarge = asset.blob.size > TWITCH_REWARD_ICON_MAX_BYTES;
        return (
          <div
            key={size}
            className="flex flex-col items-center gap-2 rounded-lg border border-surface/60 bg-bg-soft/40 p-3"
          >
            <div className="flex h-32 w-32 shrink-0 items-center justify-center rounded-md border border-surface/50 bg-[repeating-conic-gradient(#2a2a2f_0%_25%,#202024_0%_50%)] bg-[length:16px_16px] p-2">
              <img
                src={asset.url}
                alt={t('iconGenerator.sizeLabel', { size: String(size) })}
                draggable
                onDragStart={(event) => handleDragStart(event, asset)}
                onDragEnd={handleDragEnd}
                className="block max-h-full max-w-full shrink-0 cursor-grab select-none object-contain active:cursor-grabbing"
                style={{ width: size, height: size }}
                aria-label={t('iconGenerator.dragLabel', { size: String(size) })}
                title={t('iconGenerator.dragLabel', { size: String(size) })}
              />
            </div>
            <p className="text-xs font-medium text-text">
              {t('iconGenerator.sizeLabel', { size: String(size) })}
            </p>
            <p
              className={
                'text-[11px] ' + (tooLarge ? 'text-red-300' : 'text-text-muted')
              }
            >
              {tooLarge
                ? t('iconGenerator.fileTooLarge', { value: fileKb })
                : t('iconGenerator.fileSize', { value: fileKb })}
            </p>
            <a
              href={asset.url}
              download={asset.file.name}
              className="text-xs text-accent-highlight underline underline-offset-2"
            >
              {t('iconGenerator.download')}
            </a>
          </div>
        );
      })}
    </div>
  );

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        disabled={saving}
        onClick={handleClose}
        className="absolute inset-0 cursor-default bg-black/70"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="relative max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-surface/70 bg-bg-soft p-5 shadow-2xl"
        onDragEnter={handleModalDragEnter}
        onDragOver={handleModalDragOver}
        onDragLeave={handleModalDragLeave}
        onDrop={handleModalDrop}
      >
        {dragActive ? (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-xl border-2 border-dashed border-accent bg-bg/90 p-6 text-center">
            <p className="text-sm font-medium text-text">
              {t('iconGenerator.dropActive')}
            </p>
          </div>
        ) : null}
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id={titleId} className="text-lg font-semibold tracking-tight text-text">
              {t('iconGenerator.title')}
            </h2>
            <p id={descriptionId} className="mt-1 text-sm leading-6 text-text-muted">
              {t('iconGenerator.description')}
            </p>
            <p className="mt-0.5 font-mono text-xs text-text-muted">
              {command.command} · {command.media_title}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={saving}
            aria-label={t('iconGenerator.close')}
            className="rounded-md px-2 py-1 text-text-muted hover:bg-surface-soft hover:text-text disabled:opacity-50"
          >
            ×
          </button>
        </div>

        {fileError ? (
          <p role="alert" className="mt-3 text-sm text-red-300">
            {fileError}
          </p>
        ) : null}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={(event) => {
            handleFiles(event.target.files);
            event.target.value = '';
          }}
        />

        {showDropzone ? (
          <div className="mt-4 space-y-4">
            {linkedLoading ? (
              <p role="status" className="text-sm text-text-muted">
                {t('iconGenerator.loadingIcons')}
              </p>
            ) : linkedError ? (
              <p className="text-sm text-red-300">
                {t('iconGenerator.loadError', { message: linkedError })}
              </p>
            ) : linked.length > 0 ? (
              <div>
                <h3 className="text-sm font-semibold text-text">
                  {t('iconGenerator.linkedTitle')}
                </h3>
                <p className="mt-1 text-xs text-text-muted">
                  {t('iconGenerator.linkedDescription')}
                </p>
                <div className="mt-3">{renderAssets(linked)}</div>
              </div>
            ) : null}

            <div
              role="button"
              tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={handleDropzoneKeyDown}
              className={
                'flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ' +
                (dragActive
                  ? 'border-accent bg-accent/10'
                  : 'border-surface/70 bg-bg/40 hover:border-accent/60')
              }
            >
              <p className="text-sm font-medium text-text">
                {dragActive ? t('iconGenerator.dropActive') : t('iconGenerator.dropTitle')}
              </p>
              <p className="mt-1 text-xs text-text-muted">
                {t('iconGenerator.dropDescription')}
              </p>
              {linked.length > 0 ? (
                <span className="mt-3 text-xs font-medium text-accent-highlight">
                  {t('iconGenerator.replaceImage')}
                </span>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {sourceUrl ? (
              <div className="flex flex-col gap-3">
                <SquareImageCropper
                  src={sourceUrl}
                  crop={crop}
                  onCropChange={setCrop}
                  onNaturalReady={(width, height) => {
                    setNatural({ width, height });
                    setCrop((current) => current ?? centeredSquare(width, height));
                  }}
                  imageAlt={t('iconGenerator.cropAlt')}
                  zoomLabel={t('iconGenerator.cropZoom')}
                  helpText={t('iconGenerator.cropHelp')}
                />
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={saving}
                    className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                  >
                    {t('iconGenerator.changeImage')}
                  </button>
                  {usingDefaultSource ? (
                    <p className="text-xs text-text-muted">
                      {t('iconGenerator.defaultSourceNote')}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        )}

        {!showDropzone && (generating || showPreviews || generationError) ? (
          <div className="mt-4">
            <h3 className="text-sm font-semibold text-text">
              {t('iconGenerator.previewTitle')}
            </h3>
            <p className="mt-1 text-xs text-text-muted">
              {t('iconGenerator.previewDescription')}
            </p>
            <p className="mt-1 text-xs text-amber-200/80">
              {t('iconGenerator.dragHint')}
            </p>
            {generationError ? (
              <p role="alert" className="mt-2 text-sm text-red-300">
                {generationError}
              </p>
            ) : generating && !showPreviews ? (
              <p role="status" className="mt-3 text-sm text-text-muted">
                {t('iconGenerator.generating')}
              </p>
            ) : (
              <div className="mt-3">{renderAssets(assetsToShow)}</div>
            )}
          </div>
        ) : null}

        {saveError ? (
          <p role="alert" className="mt-3 text-sm text-red-300">
            {saveError}
          </p>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          {sourceUrl ? (
            <p className="mr-auto text-xs text-text-muted">
              {t('iconGenerator.savingNote')}
            </p>
          ) : null}
          <button
            type="button"
            onClick={handleClose}
            disabled={saving}
            className={buttonClassName({ variant: 'secondary', size: 'sm' })}
          >
            {t('iconGenerator.close')}
          </button>
          {sourceUrl ? (
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving || generating || !showPreviews}
              className={buttonClassName({ variant: 'primary', size: 'sm' })}
            >
              {saving ? t('iconGenerator.saving') : t('iconGenerator.save')}
            </button>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
