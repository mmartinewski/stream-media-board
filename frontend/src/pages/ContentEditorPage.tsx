import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { useTopCenterToast } from '../components/TopCenterToast';
import ContentStage, { type ActiveContentGuide } from '../components/ContentRenderer';
import EmptyState from '../components/ui/EmptyState';
import { buttonClassName } from '../components/ui/buttonStyles';
import { PlusIcon } from '../components/ui/icons';
import { api } from '../lib/api';
import {
  CONTENT_CANVAS_HEIGHT,
  CONTENT_CANVAS_WIDTH,
  CONTENT_SAFE_MARGIN_X_PERCENT,
  CONTENT_SAFE_MARGIN_Y_PERCENT,
  GOOGLE_FONT_SUGGESTIONS,
  createEmptyLayer,
  defaultStaggerForEffect,
  type ContentFontDto,
  type ContentFontResource,
  type ContentItemDto,
  type ContentLayerEffect,
  type ContentTextLayer,
} from '../lib/contentPanels';

const FIELD_CLASS =
  'w-full rounded-lg border border-surface/70 bg-bg px-3 py-2 text-sm text-text outline-none transition-colors placeholder:text-text-muted/60 focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-50';
const LABEL_CLASS = 'block text-xs font-medium text-text-muted';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

const DESIGN_WIDTH = CONTENT_CANVAS_WIDTH;
const DESIGN_HEIGHT = CONTENT_CANVAS_HEIGHT;

function roundPercent(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function percentToPx(percent: number, total: number): number {
  return (percent / 100) * total;
}

function pxToPercent(px: number, total: number): number {
  return roundPercent((px / total) * 100);
}

function displayPx(px: number): number {
  return Math.round(px * 10) / 10;
}

// Snap targets include the visible guides plus the canvas edges. The safe
// margin is 96 px on every side (5% horizontal, 8.8889% vertical).
const CANVAS_X_TARGETS = [
  0,
  CONTENT_SAFE_MARGIN_X_PERCENT,
  100 / 3,
  50,
  200 / 3,
  100 - CONTENT_SAFE_MARGIN_X_PERCENT,
  100,
].map((percent) => percentToPx(percent, DESIGN_WIDTH));
const CANVAS_Y_TARGETS = [
  0,
  CONTENT_SAFE_MARGIN_Y_PERCENT,
  100 / 3,
  50,
  200 / 3,
  100 - CONTENT_SAFE_MARGIN_Y_PERCENT,
  100,
].map((percent) => percentToPx(percent, DESIGN_HEIGHT));

interface LayerBox {
  left: number;
  centerX: number;
  right: number;
  top: number;
  centerY: number;
  bottom: number;
}

function layerBoxAt(
  layer: ContentTextLayer,
  xPx: number,
  yPx: number,
  width: number,
  height: number,
): LayerBox {
  const offsetX =
    layer.anchor_horizontal === 'center' ? width / 2 : layer.anchor_horizontal === 'right' ? width : 0;
  const offsetY =
    layer.anchor_vertical === 'middle' ? height / 2 : layer.anchor_vertical === 'bottom' ? height : 0;
  const left = xPx - offsetX;
  const top = yPx - offsetY;
  return {
    left,
    centerX: left + width / 2,
    right: left + width,
    top,
    centerY: top + height / 2,
    bottom: top + height,
  };
}

function findSnap(
  edges: number[],
  targets: number[],
  threshold: number,
): { diff: number; target: number } | null {
  let best: { diff: number; target: number } | null = null;
  for (const edge of edges) {
    for (const target of targets) {
      const diff = target - edge;
      if (Math.abs(diff) > threshold) continue;
      if (!best || Math.abs(diff) < Math.abs(best.diff)) {
        best = { diff, target };
      }
    }
  }
  return best;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

function fontsForLayerList(
  layers: ContentTextLayer[],
  fonts: ContentFontDto[],
): ContentFontResource[] {
  const byFamily = new Map(fonts.map((font) => [font.family.toLocaleLowerCase(), font]));
  const result = new Map<string, ContentFontResource>();
  for (const layer of layers) {
    const font = byFamily.get(layer.font_family.toLocaleLowerCase());
    if (font) result.set(font.slug, { family: font.family, slug: font.slug });
  }
  return [...result.values()];
}

export default function ContentEditorPage() {
  const { id: idParam } = useParams<{ id: string }>();
  const itemId = Number(idParam);
  const { t } = useTranslation('contentPanels');
  const { showToast, toastPortal } = useTopCenterToast();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [layers, setLayers] = useState<ContentTextLayer[]>([]);
  const [baseline, setBaseline] = useState('');
  const [background, setBackground] = useState<{ url: string | null; version: string | null }>({
    url: null,
    version: null,
  });
  const [fonts, setFonts] = useState<ContentFontDto[]>([]);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [backgroundBusy, setBackgroundBusy] = useState(false);
  const [fontBusy, setFontBusy] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  const [showGuides, setShowGuides] = useState(true);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [activeGuides, setActiveGuides] = useState<ActiveContentGuide[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewWrapRef = useRef<HTMLDivElement | null>(null);

  const showError = useCallback(
    (err: unknown) => showToast(err instanceof Error ? err.message : String(err), 'error'),
    [showToast],
  );

  const load = useCallback(async () => {
    if (!Number.isInteger(itemId) || itemId < 1) {
      throw new Error(t('editor.notFound'));
    }
    const [item, fontRes] = await Promise.all([api.getContentItem(itemId), api.getContentFonts()]);
    setName(item.name);
    setLayers(item.layers);
    setBaseline(JSON.stringify({ name: item.name, layers: item.layers }));
    setBackground({ url: item.background_url, version: item.background_version });
    setFonts(fontRes.fonts);
    setSelectedLayerId(item.layers[0]?.id ?? null);
  }, [itemId, t]);

  useEffect(() => {
    setLoading(true);
    void load()
      .then(() => setLoadError(null))
      .catch((err: unknown) => setLoadError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, [load]);

  const dirty = JSON.stringify({ name: name.trim(), layers }) !== baseline;
  const selectedLayer = layers.find((layer) => layer.id === selectedLayerId) ?? null;
  const selectedIndex = selectedLayer
    ? layers.findIndex((layer) => layer.id === selectedLayer.id)
    : -1;

  const cachedFonts = useMemo(
    () => new Set(fonts.map((font) => font.family.toLocaleLowerCase())),
    [fonts],
  );
  const missingFonts = useMemo(
    () =>
      [...new Set(layers.map((layer) => layer.font_family.trim()).filter(Boolean))].filter(
        (family) => !cachedFonts.has(family.toLocaleLowerCase()),
      ),
    [cachedFonts, layers],
  );
  const hasBlankFont = layers.some((layer) => !layer.font_family.trim());
  const hasBlankText = layers.some((layer) => !layer.text.trim());
  const hasLayerErrors = missingFonts.length > 0 || hasBlankFont || hasBlankText;
  const previewFonts = useMemo(() => fontsForLayerList(layers, fonts), [fonts, layers]);
  const fontSuggestions = useMemo(() => {
    const set = new Set<string>([...fonts.map((font) => font.family), ...GOOGLE_FONT_SUGGESTIONS]);
    return [...set];
  }, [fonts]);

  const updateSelected = (patch: Partial<ContentTextLayer>) => {
    if (!selectedLayerId) return;
    setLayers((prev) =>
      prev.map((layer) => (layer.id === selectedLayerId ? { ...layer, ...patch } : layer)),
    );
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!selectedLayerId) return;
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (isEditableElement(event.target)) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      const directions: Record<string, [number, number] | undefined> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      };
      const direction = directions[event.key];
      if (!direction) return;
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      const dx = direction[0] * step;
      const dy = direction[1] * step;
      setLayers((prev) =>
        prev.map((layer) =>
          layer.id === selectedLayerId
            ? {
                ...layer,
                x_percent: clamp(
                  roundPercent(layer.x_percent + (dx / DESIGN_WIDTH) * 100),
                  0,
                  100,
                ),
                y_percent: clamp(
                  roundPercent(layer.y_percent + (dy / DESIGN_HEIGHT) * 100),
                  0,
                  100,
                ),
              }
            : layer,
        ),
      );
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedLayerId]);

  const handleAddLayer = () => {
    if (layers.length >= 20) return;
    const layer = createEmptyLayer(layers.length);
    setLayers((prev) => [...prev, layer]);
    setSelectedLayerId(layer.id);
  };

  const handleDuplicateLayer = () => {
    if (!selectedLayer || layers.length >= 20) return;
    const copy: ContentTextLayer = {
      ...selectedLayer,
      id: `layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      x_percent: clamp(selectedLayer.x_percent + 3, 0, 100),
      y_percent: clamp(selectedLayer.y_percent + 3, 0, 100),
    };
    setLayers((prev) => {
      const index = prev.findIndex((layer) => layer.id === selectedLayer.id);
      const next = [...prev];
      next.splice(index + 1, 0, copy);
      return next;
    });
    setSelectedLayerId(copy.id);
  };

  const handleRemoveLayer = () => {
    if (!selectedLayer) return;
    const index = layers.findIndex((layer) => layer.id === selectedLayer.id);
    const next = layers.filter((layer) => layer.id !== selectedLayer.id);
    setLayers(next);
    setSelectedLayerId(next[Math.min(index, next.length - 1)]?.id ?? null);
  };

  const moveLayer = (direction: -1 | 1) => {
    if (!selectedLayer) return;
    const index = layers.findIndex((layer) => layer.id === selectedLayer.id);
    const target = index + direction;
    if (target < 0 || target >= layers.length) return;
    const next = [...layers];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    setLayers(next);
  };

  const handleSave = async () => {
    if (!name.trim() || hasLayerErrors) return;
    setSaving(true);
    try {
      const updated = await api.updateContentItem(itemId, { name: name.trim(), layers });
      setName(updated.name);
      setLayers(updated.layers);
      setBaseline(JSON.stringify({ name: updated.name, layers: updated.layers }));
      const fontRes = await api.getContentFonts();
      setFonts(fontRes.fonts);
      showToast(t('editor.saveSuccess'), 'success');
    } catch (err) {
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleBackgroundFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBackgroundBusy(true);
    try {
      const updated = await api.uploadContentBackground(itemId, file);
      setBackground({ url: updated.background_url, version: updated.background_version });
      showToast(t('editor.backgroundUploaded'), 'success');
    } catch (err) {
      showError(err);
    } finally {
      setBackgroundBusy(false);
    }
  };

  const handleRemoveBackground = async () => {
    setBackgroundBusy(true);
    try {
      const updated = await api.deleteContentBackground(itemId);
      setBackground({ url: updated.background_url, version: updated.background_version });
      showToast(t('editor.backgroundRemoved'), 'success');
    } catch (err) {
      showError(err);
    } finally {
      setBackgroundBusy(false);
    }
  };

  const handleLoadFont = async () => {
    if (!selectedLayer) return;
    const family = selectedLayer.font_family.trim();
    if (!family || fontBusy) return;
    setFontBusy(true);
    try {
      const font = await api.ensureContentFont(family);
      setFonts((prev) => {
        const rest = prev.filter(
          (entry) => entry.family.toLocaleLowerCase() !== font.family.toLocaleLowerCase(),
        );
        return [...rest, font].sort((a, b) => a.family.localeCompare(b.family));
      });
      updateSelected({ font_family: font.family });
      showToast(t('editor.fontLoaded'), 'success');
    } catch (err) {
      showError(err);
    } finally {
      setFontBusy(false);
    }
  };

  const handleLayerPointerDown = (
    layerId: string,
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (event.button !== 0) return;
    const layer = layers.find((entry) => entry.id === layerId);
    if (!layer) return;
    const stageEl = previewWrapRef.current?.querySelector<HTMLElement>('[data-content-stage]');
    const rect = stageEl?.getBoundingClientRect();
    if (!stageEl || !rect || rect.width === 0 || rect.height === 0) return;

    const layerEls = new Map<string, HTMLElement>();
    stageEl.querySelectorAll<HTMLElement>('[data-content-layer-id]').forEach((el) => {
      const id = el.dataset.contentLayerId;
      if (id) layerEls.set(id, el);
    });
    const selectedEl = layerEls.get(layerId);
    if (!selectedEl) return;

    const scaleX = rect.width / DESIGN_WIDTH;
    const scaleY = rect.height / DESIGN_HEIGHT;
    const otherBoxes: LayerBox[] = [];
    for (const other of layers) {
      if (other.id === layerId) continue;
      const el = layerEls.get(other.id);
      if (!el) continue;
      otherBoxes.push(
        layerBoxAt(
          other,
          percentToPx(other.x_percent, DESIGN_WIDTH),
          percentToPx(other.y_percent, DESIGN_HEIGHT),
          el.offsetWidth,
          el.offsetHeight,
        ),
      );
    }

    event.preventDefault();
    if (isEditableElement(document.activeElement)) {
      (document.activeElement as HTMLElement).blur();
    }
    setSelectedLayerId(layerId);
    setActiveGuides([]);

    const drag = {
      layerId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origX: percentToPx(layer.x_percent, DESIGN_WIDTH),
      origY: percentToPx(layer.y_percent, DESIGN_HEIGHT),
      scaleX,
      scaleY,
      threshold: 8 / Math.max(scaleX, 0.001),
      width: selectedEl.offsetWidth,
      height: selectedEl.offsetHeight,
      otherBoxes,
    };
    const layerShape = layer;

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== drag.pointerId) return;
      let anchorX = clamp(
        drag.origX + (moveEvent.clientX - drag.startX) / drag.scaleX,
        0,
        DESIGN_WIDTH,
      );
      let anchorY = clamp(
        drag.origY + (moveEvent.clientY - drag.startY) / drag.scaleY,
        0,
        DESIGN_HEIGHT,
      );
      const guides: ActiveContentGuide[] = [];

      if (showGuides && snapEnabled && !moveEvent.altKey) {
        const box = layerBoxAt(layerShape, anchorX, anchorY, drag.width, drag.height);
        const xTargets = [
          ...CANVAS_X_TARGETS,
          ...drag.otherBoxes.flatMap((other) => [other.left, other.centerX, other.right]),
        ].filter((position) => position >= 0 && position <= DESIGN_WIDTH);
        const yTargets = [
          ...CANVAS_Y_TARGETS,
          ...drag.otherBoxes.flatMap((other) => [other.top, other.centerY, other.bottom]),
        ].filter((position) => position >= 0 && position <= DESIGN_HEIGHT);

        const snapX = findSnap([box.left, box.centerX, box.right], xTargets, drag.threshold);
        if (snapX) {
          const adjusted = anchorX + snapX.diff;
          const clamped = clamp(adjusted, 0, DESIGN_WIDTH);
          if (Math.abs(adjusted - clamped) < 0.001) {
            anchorX = clamped;
            guides.push({ axis: 'x', percent: (snapX.target / DESIGN_WIDTH) * 100 });
          }
        }
        const snapY = findSnap([box.top, box.centerY, box.bottom], yTargets, drag.threshold);
        if (snapY) {
          const adjusted = anchorY + snapY.diff;
          const clamped = clamp(adjusted, 0, DESIGN_HEIGHT);
          if (Math.abs(adjusted - clamped) < 0.001) {
            anchorY = clamped;
            guides.push({ axis: 'y', percent: (snapY.target / DESIGN_HEIGHT) * 100 });
          }
        }
      }

      const nextX = pxToPercent(anchorX, DESIGN_WIDTH);
      const nextY = pxToPercent(anchorY, DESIGN_HEIGHT);
      setLayers((prev) =>
        prev.map((entry) =>
          entry.id === drag.layerId ? { ...entry, x_percent: nextX, y_percent: nextY } : entry,
        ),
      );
      setActiveGuides(guides);
    };
    const onUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== drag.pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setActiveGuides([]);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  if (loading) {
    return (
      <div role="status" aria-live="polite" className="mx-auto w-full max-w-7xl space-y-4">
        <span className="sr-only">{t('editor.loading')}</span>
        <div className="h-12 animate-pulse rounded-xl border border-surface/40 bg-bg-soft/50" aria-hidden="true" />
        <div className="h-[420px] animate-pulse rounded-xl border border-surface/40 bg-bg-soft/50" aria-hidden="true" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto w-full max-w-5xl">
        <EmptyState
          icon={null}
          title={t('editor.notFound')}
          description={loadError}
          action={
            <Link
              to="/content?tab=library"
              className={buttonClassName({ variant: 'secondary', size: 'sm' })}
            >
              {t('actions.back')}
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <>
      {toastPortal}
      <div className="pb-10">
        <header className="sticky top-0 z-30 -mx-3 -mt-4 mb-6 border-b border-surface/40 bg-bg/95 px-3 pb-3 pt-4 backdrop-blur sm:-mx-4 sm:px-4">
          <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-3">
            <Link
              to="/content?tab=library"
              className={buttonClassName({ variant: 'ghost', size: 'sm' })}
              aria-label={t('actions.back')}
            >
              ← {t('actions.back')}
            </Link>
            <div className="min-w-0 flex-1">
              <label htmlFor="content-editor-name" className="sr-only">
                {t('editor.nameLabel')}
              </label>
              <input
                id="content-editor-name"
                type="text"
                value={name}
                maxLength={100}
                onChange={(event) => setName(event.target.value)}
                placeholder={t('editor.namePlaceholder')}
                className="w-full rounded-lg border border-transparent bg-transparent px-2 py-1 text-lg font-semibold tracking-tight text-text outline-none transition-colors hover:border-surface/60 focus:border-accent focus:bg-bg"
              />
              {dirty ? (
                <p className="px-2 text-xs text-amber-300">{t('editor.unsaved')}</p>
              ) : null}
            </div>
            <button
              type="button"
              disabled={!dirty || saving || !name.trim() || hasLayerErrors}
              onClick={() => void handleSave()}
              className={buttonClassName({ variant: 'primary' })}
            >
              {saving ? t('actions.saving') : t('actions.save')}
            </button>
          </div>
        </header>

        <div className="mx-auto w-full max-w-7xl">
          {missingFonts.length > 0 || hasBlankFont || hasBlankText ? (
            <div className="mb-4 space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
              {missingFonts.length > 0 ? (
                <p>
                  {t('editor.fontNeedsLoad')}: {missingFonts.join(', ')}
                </p>
              ) : null}
              {hasBlankFont ? <p>{t('editor.fontRequired')}</p> : null}
              {hasBlankText ? <p>{t('editor.textRequired')}</p> : null}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
            <div className="min-w-0 space-y-5">
              <section className="rounded-xl border border-surface/60 bg-bg-soft/60 p-4">
                <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-text">{t('editor.canvasTitle')}</h2>
                    <p className="mt-0.5 text-xs text-text-muted">{t('editor.canvasHint')}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      aria-pressed={showGuides}
                      title={t('editor.guidesHint')}
                      onClick={() => setShowGuides((value) => !value)}
                      className={buttonClassName({
                        variant: showGuides ? 'secondary' : 'ghost',
                        size: 'sm',
                      })}
                    >
                      {t('editor.guidesLabel')}
                    </button>
                    <button
                      type="button"
                      aria-pressed={snapEnabled}
                      disabled={!showGuides}
                      title={showGuides ? t('editor.snapHint') : t('editor.guidesHint')}
                      onClick={() => setSnapEnabled((value) => !value)}
                      className={buttonClassName({
                        variant: showGuides && snapEnabled ? 'secondary' : 'ghost',
                        size: 'sm',
                      })}
                    >
                      {t('editor.snapLabel')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewKey((value) => value + 1)}
                      className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                    >
                      {t('editor.restartPreview')}
                    </button>
                  </div>
                </div>
                <div ref={previewWrapRef} className="overflow-hidden rounded-xl border border-surface/60">
                  <ContentStage
                    key={previewKey}
                    backgroundUrl={background.url}
                    layers={layers}
                    fonts={previewFonts}
                    showTransparencyGrid
                    editing
                    showGuides={showGuides}
                    activeGuides={activeGuides}
                    selectedLayerId={selectedLayerId}
                    onLayerPointerDown={handleLayerPointerDown}
                  />
                </div>
                <p className="mt-2 text-xs leading-5 text-text-muted">
                  {t('editor.keyboardHint')}
                </p>
              </section>

              <section className="rounded-xl border border-surface/60 bg-bg-soft/60 p-4">
                <h2 className="text-sm font-semibold text-text">{t('editor.backgroundTitle')}</h2>
                <p className="mt-0.5 text-xs text-text-muted">{t('editor.backgroundHint')}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(event) => void handleBackgroundFile(event)}
                  />
                  <button
                    type="button"
                    disabled={backgroundBusy}
                    onClick={() => fileInputRef.current?.click()}
                    className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                  >
                    {backgroundBusy
                      ? t('editor.uploadingBackground')
                      : background.url
                        ? t('editor.replaceBackground')
                        : t('editor.uploadBackground')}
                  </button>
                  {background.url ? (
                    <button
                      type="button"
                      disabled={backgroundBusy}
                      onClick={() => void handleRemoveBackground()}
                      className={buttonClassName({ variant: 'ghost', size: 'sm' })}
                    >
                      {backgroundBusy ? t('editor.removingBackground') : t('editor.removeBackground')}
                    </button>
                  ) : null}
                  {!background.url ? (
                    <span className="text-xs text-text-muted">{t('editor.backgroundNone')}</span>
                  ) : null}
                </div>
              </section>
            </div>

            <aside className="min-w-0 space-y-5">
              <section className="rounded-xl border border-surface/60 bg-bg-soft/60 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-text">{t('editor.layersTitle')}</h2>
                    <p className="mt-0.5 text-xs text-text-muted">{t('editor.layersHint')}</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddLayer}
                    disabled={layers.length >= 20}
                    title={layers.length >= 20 ? t('editor.layerLimit') : undefined}
                    className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                  >
                    <PlusIcon className="h-4 w-4" />
                    {t('editor.addLayer')}
                  </button>
                </div>
                {layers.length === 0 ? (
                  <p className="mt-3 rounded-lg border border-dashed border-surface/60 p-3 text-sm text-text-muted">
                    {t('editor.noLayers')}
                  </p>
                ) : (
                  <ul className="mt-3 space-y-1" aria-label={t('editor.layersTitle')}>
                    {layers.map((layer, index) => {
                      const selected = layer.id === selectedLayerId;
                      return (
                        <li key={layer.id}>
                          <button
                            type="button"
                            onClick={() => setSelectedLayerId(layer.id)}
                            aria-current={selected ? 'true' : undefined}
                            className={
                              'flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-sm transition-colors ' +
                              (selected
                                ? 'border-accent/60 bg-accent/15 text-text'
                                : 'border-transparent text-text-muted hover:bg-surface-soft/50 hover:text-text')
                            }
                          >
                            <span className="w-5 shrink-0 text-xs text-text-muted">{index + 1}</span>
                            <span className="min-w-0 flex-1 truncate">{layer.text || '—'}</span>
                            <span className="shrink-0 rounded bg-surface px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-text-muted">
                              {t(`editor.effects.${layer.effect}`)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section className="rounded-xl border border-surface/60 bg-bg-soft/60 p-4">
                {!selectedLayer ? (
                  <p className="text-sm text-text-muted">{t('editor.noLayerSelected')}</p>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-text">
                        {t('editor.layerName', { index: String(selectedIndex + 1) })}
                      </h2>
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          disabled={selectedIndex <= 0}
                          onClick={() => moveLayer(-1)}
                          aria-label={t('editor.moveUp')}
                          title={t('editor.moveUp')}
                          className={buttonClassName({ variant: 'ghost', size: 'sm' })}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          disabled={selectedIndex >= layers.length - 1}
                          onClick={() => moveLayer(1)}
                          aria-label={t('editor.moveDown')}
                          title={t('editor.moveDown')}
                          className={buttonClassName({ variant: 'ghost', size: 'sm' })}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          disabled={layers.length >= 20}
                          onClick={handleDuplicateLayer}
                          className={buttonClassName({ variant: 'ghost', size: 'sm' })}
                        >
                          {t('editor.duplicateLayer')}
                        </button>
                        <button
                          type="button"
                          onClick={handleRemoveLayer}
                          className={buttonClassName({ variant: 'danger', size: 'sm' })}
                        >
                          {t('editor.removeLayer')}
                        </button>
                      </div>
                    </div>

                    <label className={LABEL_CLASS}>
                      {t('editor.textLabel')}
                      <input
                        type="text"
                        value={selectedLayer.text}
                        maxLength={200}
                        onChange={(event) => updateSelected({ text: event.target.value })}
                        placeholder={t('editor.textPlaceholder')}
                        className={'mt-1 ' + FIELD_CLASS}
                      />
                    </label>

                    <label className={LABEL_CLASS}>
                      {t('editor.effectLabel')}
                      <select
                        value={selectedLayer.effect}
                        onChange={(event) => {
                          const effect = event.target.value as ContentLayerEffect;
                          updateSelected({
                            effect,
                            stagger_seconds: defaultStaggerForEffect(effect),
                          });
                        }}
                        className={'mt-1 ' + FIELD_CLASS}
                      >
                        {(['none', 'drop', 'typewriter', 'slam'] as const).map((effect) => (
                          <option key={effect} value={effect}>
                            {t(`editor.effects.${effect}`)}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div>
                      <label htmlFor="content-layer-font" className={LABEL_CLASS}>
                        {t('editor.fontLabel')}
                      </label>
                      <div className="mt-1 flex gap-2">
                        <input
                          id="content-layer-font"
                          type="text"
                          list="content-font-suggestions"
                          value={selectedLayer.font_family}
                          onChange={(event) => updateSelected({ font_family: event.target.value })}
                          placeholder={t('editor.fontPlaceholder')}
                          className={FIELD_CLASS}
                        />
                        <button
                          type="button"
                          disabled={
                            fontBusy ||
                            !selectedLayer.font_family.trim() ||
                            cachedFonts.has(selectedLayer.font_family.trim().toLocaleLowerCase())
                          }
                          onClick={() => void handleLoadFont()}
                          className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                        >
                          {fontBusy
                            ? t('editor.fontLoading')
                            : cachedFonts.has(selectedLayer.font_family.trim().toLocaleLowerCase())
                              ? t('editor.fontCached')
                              : t('editor.fontLoad')}
                        </button>
                      </div>
                      <datalist id="content-font-suggestions">
                        {fontSuggestions.map((family) => (
                          <option key={family} value={family} />
                        ))}
                      </datalist>
                      <p className="mt-1 text-xs leading-5 text-text-muted">{t('editor.fontHint')}</p>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <label className={LABEL_CLASS}>
                        {t('editor.sizeLabel')}
                        <input
                          type="number"
                          min={8}
                          max={400}
                          step={1}
                          value={selectedLayer.font_size}
                          onChange={(event) =>
                            updateSelected({
                              font_size: clamp(Number(event.target.value) || 8, 8, 400),
                            })
                          }
                          className={'mt-1 ' + FIELD_CLASS}
                        />
                      </label>
                      <label className={LABEL_CLASS}>
                        {t('editor.colorLabel')}
                        <div className="mt-1 flex items-center gap-2">
                          <input
                            type="color"
                            value={selectedLayer.color}
                            onChange={(event) => updateSelected({ color: event.target.value })}
                            aria-label={t('editor.colorLabel')}
                            className="h-9 w-12 cursor-pointer rounded border border-surface/70 bg-bg p-1"
                          />
                          <code className="text-xs text-text-muted">{selectedLayer.color}</code>
                        </div>
                      </label>
                    </div>

                    <fieldset>
                      <legend className={LABEL_CLASS}>{t('editor.styleLabel')}</legend>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                        {(
                          [
                            ['bold', 'editor.bold'],
                            ['italic', 'editor.italic'],
                            ['underline', 'editor.underline'],
                            ['strikethrough', 'editor.strikethrough'],
                            ['shadow', 'editor.shadow'],
                          ] as const
                        ).map(([key, labelKey]) => (
                          <label key={key} className="flex items-center gap-2 text-text">
                            <input
                              type="checkbox"
                              checked={selectedLayer[key]}
                              onChange={(event) => updateSelected({ [key]: event.target.checked })}
                              className="h-4 w-4 accent-accent"
                            />
                            {t(labelKey)}
                          </label>
                        ))}
                      </div>
                      {selectedLayer.shadow ? (
                        <div className="mt-3 space-y-3 rounded-lg border border-surface/50 bg-bg/40 p-3">
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <span className={LABEL_CLASS}>{t('editor.shadowColor')}</span>
                              <div className="mt-1 flex items-center gap-2">
                                <input
                                  type="color"
                                  value={selectedLayer.shadow_color}
                                  onChange={(event) =>
                                    updateSelected({ shadow_color: event.target.value })
                                  }
                                  aria-label={t('editor.shadowColor')}
                                  className="h-9 w-12 cursor-pointer rounded border border-surface/70 bg-bg p-1"
                                />
                                <code className="text-xs text-text-muted">
                                  {selectedLayer.shadow_color}
                                </code>
                              </div>
                            </div>
                            <label className={LABEL_CLASS}>
                              {t('editor.shadowOpacity')}
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step={1}
                                value={selectedLayer.shadow_opacity}
                                onChange={(event) =>
                                  updateSelected({
                                    shadow_opacity: clamp(
                                      Number(event.target.value) || 0,
                                      0,
                                      100,
                                    ),
                                  })
                                }
                                className={'mt-1 ' + FIELD_CLASS}
                              />
                            </label>
                          </div>
                          <div className="grid grid-cols-3 gap-3">
                            <label className={LABEL_CLASS}>
                              {t('editor.shadowOffsetX')}
                              <input
                                type="number"
                                min={-100}
                                max={100}
                                step={1}
                                value={selectedLayer.shadow_offset_x}
                                onChange={(event) =>
                                  updateSelected({
                                    shadow_offset_x: clamp(
                                      Number(event.target.value) || 0,
                                      -100,
                                      100,
                                    ),
                                  })
                                }
                                className={'mt-1 ' + FIELD_CLASS}
                              />
                            </label>
                            <label className={LABEL_CLASS}>
                              {t('editor.shadowOffsetY')}
                              <input
                                type="number"
                                min={-100}
                                max={100}
                                step={1}
                                value={selectedLayer.shadow_offset_y}
                                onChange={(event) =>
                                  updateSelected({
                                    shadow_offset_y: clamp(
                                      Number(event.target.value) || 0,
                                      -100,
                                      100,
                                    ),
                                  })
                                }
                                className={'mt-1 ' + FIELD_CLASS}
                              />
                            </label>
                            <label className={LABEL_CLASS}>
                              {t('editor.shadowBlur')}
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step={1}
                                value={selectedLayer.shadow_blur}
                                onChange={(event) =>
                                  updateSelected({
                                    shadow_blur: clamp(Number(event.target.value) || 0, 0, 100),
                                  })
                                }
                                className={'mt-1 ' + FIELD_CLASS}
                              />
                            </label>
                          </div>
                          <p className="text-xs leading-5 text-text-muted">
                            {t('editor.shadowHint')}
                          </p>
                        </div>
                      ) : null}
                    </fieldset>

                    <fieldset className="space-y-3 border-t border-surface/40 pt-3">
                      <legend className={LABEL_CLASS}>{t('editor.positionLabel')}</legend>
                      <div className="grid grid-cols-2 gap-3">
                        <label className={LABEL_CLASS}>
                          {t('editor.xLabel')}
                          <input
                            type="number"
                            min={0}
                            max={DESIGN_WIDTH}
                            step={1}
                            value={displayPx(percentToPx(selectedLayer.x_percent, DESIGN_WIDTH))}
                            onChange={(event) =>
                              updateSelected({
                                x_percent: pxToPercent(
                                  clamp(Number(event.target.value) || 0, 0, DESIGN_WIDTH),
                                  DESIGN_WIDTH,
                                ),
                              })
                            }
                            className={'mt-1 ' + FIELD_CLASS}
                          />
                        </label>
                        <label className={LABEL_CLASS}>
                          {t('editor.yLabel')}
                          <input
                            type="number"
                            min={0}
                            max={DESIGN_HEIGHT}
                            step={1}
                            value={displayPx(percentToPx(selectedLayer.y_percent, DESIGN_HEIGHT))}
                            onChange={(event) =>
                              updateSelected({
                                y_percent: pxToPercent(
                                  clamp(Number(event.target.value) || 0, 0, DESIGN_HEIGHT),
                                  DESIGN_HEIGHT,
                                ),
                              })
                            }
                            className={'mt-1 ' + FIELD_CLASS}
                          />
                        </label>
                        <label className={LABEL_CLASS}>
                          {t('editor.anchorHorizontalLabel')}
                          <select
                            value={selectedLayer.anchor_horizontal}
                            onChange={(event) =>
                              updateSelected({
                                anchor_horizontal: event.target
                                  .value as ContentTextLayer['anchor_horizontal'],
                              })
                            }
                            className={'mt-1 ' + FIELD_CLASS}
                          >
                            {(['left', 'center', 'right'] as const).map((anchor) => (
                              <option key={anchor} value={anchor}>
                                {t(`editor.anchors.${anchor}`)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className={LABEL_CLASS}>
                          {t('editor.anchorVerticalLabel')}
                          <select
                            value={selectedLayer.anchor_vertical}
                            onChange={(event) =>
                              updateSelected({
                                anchor_vertical: event.target
                                  .value as ContentTextLayer['anchor_vertical'],
                              })
                            }
                            className={'mt-1 ' + FIELD_CLASS}
                          >
                            {(['top', 'middle', 'bottom'] as const).map((anchor) => (
                              <option key={anchor} value={anchor}>
                                {t(`editor.anchors.${anchor}`)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className={LABEL_CLASS + ' col-span-2'}>
                          {t('editor.textAlignLabel')}
                          <select
                            value={selectedLayer.text_align}
                            onChange={(event) =>
                              updateSelected({ text_align: event.target.value as ContentTextLayer['text_align'] })
                            }
                            className={'mt-1 ' + FIELD_CLASS}
                          >
                            {(['left', 'center', 'right'] as const).map((align) => (
                              <option key={align} value={align}>
                                {t(`editor.anchors.${align}`)}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </fieldset>

                    <fieldset className="space-y-3 border-t border-surface/40 pt-3">
                      <legend className={LABEL_CLASS}>{t('editor.timingLabel')}</legend>
                      <div className="grid grid-cols-2 gap-3">
                        <label className={LABEL_CLASS}>
                          {t('editor.loopLabel')}
                          <input
                            type="number"
                            min={0.5}
                            max={60}
                            step={0.1}
                            disabled={selectedLayer.effect === 'none'}
                            value={selectedLayer.loop_seconds}
                            onChange={(event) =>
                              updateSelected({
                                loop_seconds: clamp(Number(event.target.value) || 0.5, 0.5, 60),
                              })
                            }
                            className={'mt-1 ' + FIELD_CLASS}
                          />
                        </label>
                        <label className={LABEL_CLASS}>
                          {t('editor.staggerLabel')}
                          <input
                            type="number"
                            min={0}
                            max={2}
                            step={0.005}
                            disabled={selectedLayer.effect === 'none' || selectedLayer.effect === 'slam'}
                            value={selectedLayer.stagger_seconds}
                            onChange={(event) =>
                              updateSelected({
                                stagger_seconds: clamp(Number(event.target.value) || 0, 0, 2),
                              })
                            }
                            className={'mt-1 ' + FIELD_CLASS}
                          />
                        </label>
                      </div>
                      <p className="text-xs leading-5 text-text-muted">{t('editor.timingHint')}</p>
                    </fieldset>
                  </div>
                )}
              </section>
            </aside>
          </div>
        </div>
      </div>
    </>
  );
}
