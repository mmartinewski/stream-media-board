import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import AnchorPicker from '../components/layout/AnchorPicker';
import LayoutStagePreview, {
  type LayoutPreviewSlot,
} from '../components/layout/LayoutStagePreview';
import MarginSliders from '../components/layout/MarginSliders';
import { api, type LayoutAreaDto, type StageCategoryDto } from '../lib/api';
import { copyTextToClipboard } from '../lib/clipboard';
import {
  LAYOUT_PREVIEW_ASPECTS,
  toPreviewLayoutArea,
} from '../lib/layoutSlot';
import { getBrowserOverlayUrl } from '../lib/overlay';

type AreaForm = Omit<LayoutAreaDto, 'id' | 'created_at'>;
type CategoryDraft = {
  name: string;
  color: string;
  fade_in_ms: number;
  fade_out_ms: number;
  landscape_area_id: number | null;
  portrait_area_id: number | null;
};

const EMPTY_FORM: AreaForm = {
  stage_category_id: 0,
  name: '',
  sort_order: 0,
  anchor_vertical: 'top',
  anchor_horizontal: 'right',
  margin_top: 5,
  margin_right: 5,
  margin_bottom: 0,
  margin_left: 0,
  max_width_percent: 35,
  max_height_percent: 45,
  is_fullscreen: 0,
};

function findArea(areas: LayoutAreaDto[], id: number | null | undefined): LayoutAreaDto | null {
  if (id == null) return null;
  return areas.find((a) => a.id === id) ?? null;
}

function categoryDraftFrom(category: StageCategoryDto): CategoryDraft {
  return {
    name: category.name,
    color: category.color,
    fade_in_ms: category.fade_in_ms,
    fade_out_ms: category.fade_out_ms,
    landscape_area_id: category.landscape_area_id,
    portrait_area_id: category.portrait_area_id,
  };
}

export default function LayoutAreasPage() {
  const [categories, setCategories] = useState<StageCategoryDto[]>([]);
  const [allAreas, setAllAreas] = useState<LayoutAreaDto[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraft] = useState<CategoryDraft | null>(null);
  const [editingId, setEditingId] = useState<number | 'new' | null>(null);
  const [form, setForm] = useState<AreaForm>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reorderingId, setReorderingId] = useState<number | null>(null);
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryCopyFrom, setNewCategoryCopyFrom] = useState<string>('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  const reload = useCallback(async (preferredId?: number | null) => {
    const [categoriesRes, areasRes] = await Promise.all([
      api.getStageCategories(),
      api.getLayoutAreas(),
    ]);
    setCategories(categoriesRes.categories);
    setAllAreas(areasRes.areas);
    setSelectedId((current) => {
      const wanted = preferredId ?? current;
      if (wanted != null && categoriesRes.categories.some((c) => c.id === wanted)) {
        return wanted;
      }
      return (
        categoriesRes.categories.find((c) => c.is_default === 1)?.id ??
        categoriesRes.categories[0]?.id ??
        null
      );
    });
  }, []);

  useEffect(() => {
    void reload().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : String(err));
    });
  }, [reload]);

  const selectedCategory = useMemo(
    () => categories.find((category) => category.id === selectedId) ?? null,
    [categories, selectedId],
  );
  const areas = useMemo(
    () =>
      selectedId == null
        ? []
        : allAreas
            .filter((area) => area.stage_category_id === selectedId)
            .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)),
    [allAreas, selectedId],
  );

  const selectedCategorySyncKey = selectedCategory
    ? JSON.stringify([
        selectedCategory.id,
        selectedCategory.name,
        selectedCategory.color,
        selectedCategory.fade_in_ms,
        selectedCategory.fade_out_ms,
        selectedCategory.landscape_area_id,
        selectedCategory.portrait_area_id,
      ])
    : '';

  useEffect(() => {
    if (!selectedCategory) {
      setDraft(null);
      return;
    }
    setDraft(categoryDraftFrom(selectedCategory));
    setEditingId(null);
    setCopiedUrl(false);
    // Sync only when persisted category fields change, not on typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCategorySyncKey]);

  const previewArea = useMemo(
    () => toPreviewLayoutArea({ ...form, id: typeof editingId === 'number' ? editingId : 0 }),
    [form, editingId],
  );

  const editPreviewSlots: LayoutPreviewSlot[] = useMemo(
    () => [
      {
        area: previewArea,
        ...LAYOUT_PREVIEW_ASPECTS.landscape,
        variant: 'edit-landscape',
        label: `16:9 · ${form.name || 'Area'}`,
      },
      {
        area: previewArea,
        ...LAYOUT_PREVIEW_ASPECTS.portrait,
        variant: 'edit-portrait',
        label: `9:16 · ${form.name || 'Area'}`,
      },
    ],
    [previewArea, form.name],
  );

  const mappingPreviewSlots: LayoutPreviewSlot[] = useMemo(() => {
    if (!draft) return [];
    const landscapeArea = findArea(areas, draft.landscape_area_id);
    const portraitArea = findArea(areas, draft.portrait_area_id);
    const slots: LayoutPreviewSlot[] = [];
    if (landscapeArea) {
      slots.push({
        area: landscapeArea,
        ...LAYOUT_PREVIEW_ASPECTS.landscape,
        variant: 'map-landscape',
        label: `Landscape → ${landscapeArea.name}`,
      });
    }
    if (portraitArea) {
      slots.push({
        area: portraitArea,
        ...LAYOUT_PREVIEW_ASPECTS.portrait,
        variant: 'map-portrait',
        label: `Portrait → ${portraitArea.name}`,
      });
    }
    return slots;
  }, [areas, draft]);

  const startNewArea = () => {
    if (selectedId == null) return;
    const maxOrder = areas.reduce((m, a) => Math.max(m, a.sort_order), 0);
    setEditingId('new');
    setForm({
      ...EMPTY_FORM,
      stage_category_id: selectedId,
      name: 'New area',
      sort_order: maxOrder + 10,
    });
    setError(null);
  };

  const startEdit = (area: LayoutAreaDto) => {
    setEditingId(area.id);
    setForm({
      stage_category_id: area.stage_category_id,
      name: area.name,
      sort_order: area.sort_order,
      anchor_vertical: area.anchor_vertical,
      anchor_horizontal: area.anchor_horizontal,
      margin_top: area.margin_top,
      margin_right: area.margin_right,
      margin_bottom: area.margin_bottom,
      margin_left: area.margin_left,
      max_width_percent: area.max_width_percent,
      max_height_percent: area.max_height_percent,
      is_fullscreen: area.is_fullscreen,
    });
    setError(null);
  };

  const saveArea = async () => {
    if (selectedId == null) return;
    setSaving(true);
    setError(null);
    try {
      const payload = { ...form, stage_category_id: selectedId };
      if (editingId === 'new') {
        await api.createLayoutArea(payload);
      } else if (typeof editingId === 'number') {
        await api.updateLayoutArea(editingId, payload);
      }
      setEditingId(null);
      await reload(selectedId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const removeArea = async (id: number) => {
    if (!window.confirm('Delete this layout area?')) return;
    setError(null);
    try {
      await api.deleteLayoutArea(id);
      if (editingId === id) setEditingId(null);
      await reload(selectedId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const moveArea = async (id: number, direction: 'up' | 'down') => {
    const index = areas.findIndex((a) => a.id === id);
    const swapIndex = direction === 'up' ? index - 1 : index + 1;
    if (index < 0 || swapIndex < 0 || swapIndex >= areas.length) return;

    const current = areas[index];
    const other = areas[swapIndex];
    if (!current || !other) return;

    const toPayload = (area: LayoutAreaDto, sort_order: number): AreaForm => ({
      stage_category_id: area.stage_category_id,
      name: area.name,
      sort_order,
      anchor_vertical: area.anchor_vertical,
      anchor_horizontal: area.anchor_horizontal,
      margin_top: area.margin_top,
      margin_right: area.margin_right,
      margin_bottom: area.margin_bottom,
      margin_left: area.margin_left,
      max_width_percent: area.max_width_percent,
      max_height_percent: area.max_height_percent,
      is_fullscreen: area.is_fullscreen,
    });

    setReorderingId(id);
    setError(null);
    try {
      await Promise.all([
        api.updateLayoutArea(current.id, toPayload(current, other.sort_order)),
        api.updateLayoutArea(other.id, toPayload(other, current.sort_order)),
      ]);
      await reload(selectedId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setReorderingId(null);
    }
  };

  const saveCategory = async () => {
    if (selectedId == null || !draft) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await api.updateStageCategory(selectedId, draft);
      setDraft(categoryDraftFrom(updated));
      await reload(selectedId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const createCategory = async () => {
    if (!newCategoryName.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const created = await api.createStageCategory({
        name: newCategoryName.trim(),
        copy_from_id: newCategoryCopyFrom ? Number(newCategoryCopyFrom) : null,
      });
      setCreatingCategory(false);
      setNewCategoryName('');
      setNewCategoryCopyFrom('');
      await reload(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const removeCategory = async () => {
    if (!selectedCategory || selectedCategory.is_default === 1) return;
    const message =
      selectedCategory.clip_count > 0
        ? `Delete “${selectedCategory.name}”? Its ${selectedCategory.clip_count} clip(s) will move to the default stage category and lose their default area.`
        : `Delete “${selectedCategory.name}” and its layout areas?`;
    if (!window.confirm(message)) return;
    setSaving(true);
    setError(null);
    try {
      await api.deleteStageCategory(selectedCategory.id);
      await reload(categories.find((c) => c.is_default === 1)?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const stageUrl = selectedCategory
    ? getBrowserOverlayUrl(
        'stage',
        window.location.origin,
        selectedCategory.is_default === 1 ? undefined : { categoryKey: selectedCategory.key },
      )
    : '';

  const copyStageUrl = () => {
    if (!stageUrl) return;
    void copyTextToClipboard(stageUrl).then((copied) => {
      if (!copied) return;
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1500);
    });
  };

  const formDisabled = form.is_fullscreen === 1;

  return (
    <section className="space-y-8">
      <div>
        <h1 className="text-xl font-semibold">Layout areas</h1>
        <p className="mt-1 text-sm text-text-muted">
          Stage categories separate playback surfaces. Each category has its own OBS browser
          source URL, layout areas, orientation defaults and fade timing. Clips only play on the
          stage of their category.
        </p>
      </div>

      {error ? (
        <p className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">
          {error}
        </p>
      ) : null}

      <div className="rounded-md border border-surface bg-surface-soft p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Stage categories</h2>
          <button
            type="button"
            onClick={() => setCreatingCategory((current) => !current)}
            className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-bg"
          >
            New stage category
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {categories.map((category) => {
            const selected = category.id === selectedId;
            return (
              <button
                key={category.id}
                type="button"
                onClick={() => setSelectedId(category.id)}
                className={
                  'flex items-center gap-2 rounded-md border px-3 py-2 text-left text-sm transition ' +
                  (selected
                    ? 'border-accent bg-accent/10 text-text'
                    : 'border-surface bg-bg hover:border-accent/60')
                }
              >
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: category.color }}
                />
                <span className="font-medium">{category.name}</span>
                {category.is_default === 1 ? (
                  <span className="text-[10px] uppercase tracking-wide text-text-muted">
                    default
                  </span>
                ) : null}
                <span
                  title={
                    category.connected_clients > 0
                      ? `${category.connected_clients} stage browser source(s) connected`
                      : 'No stage browser source connected'
                  }
                  className={
                    'h-2 w-2 rounded-full ' +
                    (category.connected_clients > 0 ? 'bg-emerald-400' : 'bg-zinc-600')
                  }
                />
              </button>
            );
          })}
        </div>

        {creatingCategory ? (
          <div className="mt-4 rounded-md border border-surface bg-bg p-3">
            <p className="text-sm font-medium">Create stage category</p>
            <p className="mt-1 text-xs text-text-muted">
              Layout areas and orientation defaults are copied. Fade starts disabled (0 ms) so a
              Chroma Key source is not affected until you choose otherwise.
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <label className="text-sm">
                <span className="block text-xs text-text-muted">Name</span>
                <input
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="Green screen"
                  className="mt-1 rounded-md border border-surface bg-surface-soft px-2 py-1.5"
                />
              </label>
              <label className="text-sm">
                <span className="block text-xs text-text-muted">Copy layout from</span>
                <select
                  value={newCategoryCopyFrom}
                  onChange={(e) => setNewCategoryCopyFrom(e.target.value)}
                  className="form-select mt-1 rounded-md border border-surface bg-surface-soft pl-2 pr-8 py-1.5"
                >
                  <option value="">Default category</option>
                  {categories
                    .filter((category) => category.is_default !== 1)
                    .map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                </select>
              </label>
              <button
                type="button"
                disabled={saving || !newCategoryName.trim()}
                onClick={() => void createCategory()}
                className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-bg disabled:opacity-50"
              >
                Create
              </button>
              <button
                type="button"
                onClick={() => setCreatingCategory(false)}
                className="rounded-md border border-surface px-3 py-2 text-sm"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {selectedCategory && draft ? (
        <div className="space-y-4 rounded-md border border-surface bg-surface-soft p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">
                {selectedCategory.is_default === 1
                  ? 'Default category'
                  : `Category: ${selectedCategory.name}`}
              </h2>
              <p className="mt-1 text-xs text-text-muted">
                {selectedCategory.clip_count} video clip(s) · {selectedCategory.area_count} area(s)
                · {selectedCategory.connected_clients} connected browser source(s)
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveCategory()}
                className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-bg disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save category'}
              </button>
              {selectedCategory.is_default !== 1 ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void removeCategory()}
                  className="rounded-md border border-red-500/40 px-4 py-2 text-sm text-red-200 hover:bg-red-500/10 disabled:opacity-50"
                >
                  Delete category
                </button>
              ) : null}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <label className="block text-sm">
              <span className="font-medium">Name</span>
              <input
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                maxLength={80}
                className="mt-1 w-full rounded-md border border-surface bg-bg px-2 py-2"
              />
            </label>
            <div className="grid grid-cols-[auto_1fr] gap-3">
              <label className="block text-sm">
                <span className="font-medium">Color</span>
                <input
                  type="color"
                  value={draft.color}
                  onChange={(e) => setDraft({ ...draft, color: e.target.value })}
                  className="mt-1 block h-10 w-14 cursor-pointer rounded border border-surface bg-bg p-1"
                />
              </label>
              <div className="min-w-0">
                <span className="text-sm font-medium">OBS browser source URL</span>
                <div className="mt-1 flex gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-md border border-surface bg-bg px-2 py-2 text-xs">
                    {stageUrl}
                  </code>
                  <button
                    type="button"
                    onClick={copyStageUrl}
                    className="shrink-0 rounded-md border border-surface px-3 py-1.5 text-xs hover:border-accent"
                  >
                    {copiedUrl ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold">Transition</h3>
            <p className="mt-1 text-xs text-text-muted">
              Opacity fade. Use <strong>0 ms</strong> to disable it and hard-cut instead — required
              when OBS applies Chroma Key to this browser source, because partial opacity changes
              the keyed color. Applies from the next play.
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-4">
              <label className="block text-sm">
                <span className="font-medium">Fade in (ms)</span>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  step={50}
                  value={draft.fade_in_ms}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      fade_in_ms: Math.min(
                        5000,
                        Math.max(0, Math.round(Number(e.target.value) || 0)),
                      ),
                    })
                  }
                  className="mt-1 w-28 rounded-md border border-surface bg-bg px-2 py-1.5"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium">Fade out (ms)</span>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  step={50}
                  value={draft.fade_out_ms}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      fade_out_ms: Math.min(
                        5000,
                        Math.max(0, Math.round(Number(e.target.value) || 0)),
                      ),
                    })
                  }
                  className="mt-1 w-28 rounded-md border border-surface bg-bg px-2 py-1.5"
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  setDraft({ ...draft, fade_in_ms: 0, fade_out_ms: 0 })
                }
                className="rounded-md border border-surface px-3 py-1.5 text-sm hover:border-accent"
              >
                No fade (Chroma Key)
              </button>
              <span className="text-xs text-text-muted">
                Optional URL override: <code>fade_in_ms</code> / <code>fade_out_ms</code>
              </span>
            </div>
          </div>

          <div>
            <h3 className="text-base font-semibold">Display defaults by orientation</h3>
            <p className="mt-1 text-xs text-text-muted">
              Used for clips in this stage category when you press ▶ (unless the clip has its own
              default area).
            </p>

            <div className="mt-4 grid gap-6 lg:grid-cols-2 lg:items-start">
              <div className="space-y-4">
                <label className="block text-sm">
                  <span className="font-medium">Landscape clips</span>
                  <select
                    className="form-select mt-1 w-full rounded-md border border-surface bg-bg pl-2 pr-9 py-2 text-sm"
                    value={draft.landscape_area_id ?? ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        landscape_area_id: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                  >
                    <option value="">—</option>
                    {areas.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="font-medium">Portrait clips</span>
                  <select
                    className="form-select mt-1 w-full rounded-md border border-surface bg-bg pl-2 pr-9 py-2 text-sm"
                    value={draft.portrait_area_id ?? ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        portrait_area_id: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                  >
                    <option value="">—</option>
                    {areas.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveCategory()}
                  className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-bg disabled:opacity-50"
                >
                  Save category settings
                </button>
              </div>

              <div>
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-text-muted">
                  Mapping preview
                </p>
                {mappingPreviewSlots.length > 0 ? (
                  <LayoutStagePreview slots={mappingPreviewSlots} />
                ) : (
                  <p className="text-sm text-text-muted">
                    Select landscape and portrait areas to preview both slots on the stage.
                  </p>
                )}
                <p className="mt-2 text-xs text-text-muted">
                  <span className="text-sky-300">Blue</span> = 16:9 landscape clip ·{' '}
                  <span className="text-violet-300">Purple</span> = 9:16 portrait clip
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {selectedCategory ? (
        <>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={startNewArea}
              className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-bg"
            >
              New area
            </button>
            <button
              type="button"
              onClick={() => void reload(selectedCategory.id)}
              className="rounded-md border border-surface px-4 py-2 text-sm"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={() =>
                void api
                  .restoreLayoutAreaDefaults(selectedCategory.id)
                  .then(() => reload(selectedCategory.id))
                  .catch((err: unknown) => {
                    setError(err instanceof Error ? err.message : String(err));
                  })
              }
              className="rounded-md border border-surface px-4 py-2 text-sm"
            >
              Restore default areas
            </button>
            <Link to="/" className="rounded-md border border-surface px-4 py-2 text-sm">
              Back to Media Board
            </Link>
          </div>

          <div>
            <h2 className="mb-2 text-base font-semibold">
              Areas in {selectedCategory.name}
            </h2>
            {areas.length === 0 ? (
              <p className="text-sm text-text-muted">
                This stage category has no areas yet. Create one or restore the defaults.
              </p>
            ) : null}
            <ul className="space-y-2">
              {areas.map((area, index) => (
                <li
                  key={area.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-surface bg-bg-soft px-3 py-2 text-sm"
                >
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{area.name}</span>
                    <span className="ml-2 text-xs text-text-muted">
                      {area.anchor_vertical}-{area.anchor_horizontal} · max{' '}
                      {area.max_width_percent}×{area.max_height_percent}%
                      {area.is_fullscreen ? ' · fullscreen' : ''}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      title="Move up"
                      disabled={index === 0 || reorderingId !== null}
                      onClick={() => void moveArea(area.id, 'up')}
                      className="rounded border border-surface px-2 py-0.5 text-xs disabled:opacity-40"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      title="Move down"
                      disabled={index === areas.length - 1 || reorderingId !== null}
                      onClick={() => void moveArea(area.id, 'down')}
                      className="rounded border border-surface px-2 py-0.5 text-xs disabled:opacity-40"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(area)}
                      className="px-2 text-accent hover:underline"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeArea(area.id)}
                      className="px-2 text-red-200 hover:underline"
                    >
                      Delete
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : null}

      {editingId !== null ? (
        <form
          className="rounded-md border border-surface bg-surface-soft p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void saveArea();
          }}
        >
          <h2 className="text-base font-semibold">
            {editingId === 'new' ? 'New area' : 'Edit area'}
            {selectedCategory ? (
              <span className="ml-2 text-sm font-normal text-text-muted">
                in {selectedCategory.name}
              </span>
            ) : null}
          </h2>

          <div className="mt-4 grid gap-6 xl:grid-cols-2 xl:items-start">
            <div className="space-y-4">
              <label className="block text-sm">
                Name
                <input
                  className="mt-1 w-full rounded-md border border-surface bg-bg px-2 py-2"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
              </label>

              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.is_fullscreen === 1}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      is_fullscreen: e.target.checked ? 1 : 0,
                      max_width_percent: e.target.checked ? 100 : form.max_width_percent,
                      max_height_percent: e.target.checked ? 100 : form.max_height_percent,
                      margin_top: e.target.checked ? 0 : form.margin_top,
                      margin_right: e.target.checked ? 0 : form.margin_right,
                      margin_bottom: e.target.checked ? 0 : form.margin_bottom,
                      margin_left: e.target.checked ? 0 : form.margin_left,
                    })
                  }
                />
                Fullscreen area (fills entire stage)
              </label>

              <AnchorPicker
                vertical={form.anchor_vertical}
                horizontal={form.anchor_horizontal}
                disabled={formDisabled}
                onChange={(anchor_vertical, anchor_horizontal) =>
                  setForm({ ...form, anchor_vertical, anchor_horizontal })
                }
              />

              <MarginSliders
                key={String(editingId ?? 'none')}
                marginTop={form.margin_top}
                marginRight={form.margin_right}
                marginBottom={form.margin_bottom}
                marginLeft={form.margin_left}
                disabled={formDisabled}
                onChange={(margins) => setForm({ ...form, ...margins })}
              />

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="flex justify-between text-xs text-text-muted">
                    <span>Max width</span>
                    <span>{form.max_width_percent}%</span>
                  </span>
                  <input
                    type="range"
                    min={5}
                    max={100}
                    disabled={formDisabled}
                    value={form.max_width_percent}
                    onChange={(e) =>
                      setForm({ ...form, max_width_percent: Number(e.target.value) })
                    }
                    className="mt-1 w-full accent-accent"
                  />
                </label>
                <label className="block text-sm">
                  <span className="flex justify-between text-xs text-text-muted">
                    <span>Max height</span>
                    <span>{form.max_height_percent}%</span>
                  </span>
                  <input
                    type="range"
                    min={5}
                    max={100}
                    disabled={formDisabled}
                    value={form.max_height_percent}
                    onChange={(e) =>
                      setForm({ ...form, max_height_percent: Number(e.target.value) })
                    }
                    className="mt-1 w-full accent-accent"
                  />
                </label>
              </div>
            </div>

            <div className="xl:sticky xl:top-4">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-text-muted">
                Live preview
              </p>
              <LayoutStagePreview
                slots={editPreviewSlots}
                marginGuideArea={formDisabled ? null : previewArea}
              />
              <p className="mt-2 text-xs text-text-muted">
                Dashed box = margin bounds. Uses the same sizing as the OBS stage overlay.
              </p>
            </div>
          </div>

          <div className="mt-6 flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-bg disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save area'}
            </button>
            <button
              type="button"
              onClick={() => setEditingId(null)}
              className="rounded-md border border-surface px-4 py-2 text-sm"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
