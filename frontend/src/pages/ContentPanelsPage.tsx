import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTopCenterToast } from '../components/TopCenterToast';
import { ContentPanelsIcon } from '../components/navigation/navIcons';
import CardActionMenu from '../components/ui/CardActionMenu';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import EmptyState from '../components/ui/EmptyState';
import PageHeader from '../components/ui/PageHeader';
import SearchableSelect, {
  type SearchableSelectOption,
} from '../components/ui/SearchableSelect';
import ShortFormDialog from '../components/ui/ShortFormDialog';
import { PlusIcon } from '../components/ui/icons';
import { buttonClassName } from '../components/ui/buttonStyles';
import { PAGE_CONTENT_CLASS } from '../components/ui/pageLayout';
import ContentStage from '../components/ContentRenderer';
import { api } from '../lib/api';
import { copyTextToClipboard } from '../lib/clipboard';
import {
  createEmptyLayer,
  getContentPanelOverlayUrl,
  type ContentFontDto,
  type ContentFontResource,
  type ContentItemDto,
  type ContentPanelDto,
} from '../lib/contentPanels';

type PanelDialogState =
  | { mode: 'create' }
  | { mode: 'edit'; panel: ContentPanelDto }
  | null;

const FIELD_CLASS =
  'w-full rounded-lg border border-surface/70 bg-bg px-3 py-2 text-sm text-text outline-none transition-colors placeholder:text-text-muted/60 focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-50';

function fontsForItem(item: ContentItemDto, fonts: ContentFontDto[]): ContentFontResource[] {
  const byFamily = new Map(fonts.map((font) => [font.family.toLocaleLowerCase(), font]));
  const result = new Map<string, ContentFontResource>();
  for (const layer of item.layers) {
    const font = byFamily.get(layer.font_family.toLocaleLowerCase());
    if (font) result.set(font.slug, { family: font.family, slug: font.slug });
  }
  return [...result.values()];
}

export default function ContentPanelsPage() {
  const { t } = useTranslation('contentPanels');
  const navigate = useNavigate();
  const { showToast, toastPortal } = useTopCenterToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get('tab') === 'library' ? 'library' : 'panels';

  const [panels, setPanels] = useState<ContentPanelDto[]>([]);
  const [items, setItems] = useState<ContentItemDto[]>([]);
  const [fonts, setFonts] = useState<ContentFontDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [creatingContent, setCreatingContent] = useState(false);
  const [busyPanelId, setBusyPanelId] = useState<number | null>(null);
  const [dialog, setDialog] = useState<PanelDialogState>(null);
  const [dialogName, setDialogName] = useState('');
  const [dialogDefaultId, setDialogDefaultId] = useState('');
  const [savingDialog, setSavingDialog] = useState(false);
  const [deletePanelTarget, setDeletePanelTarget] = useState<ContentPanelDto | null>(null);
  const [deleteItemTarget, setDeleteItemTarget] = useState<ContentItemDto | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [duplicatingItemId, setDuplicatingItemId] = useState<number | null>(null);

  const showError = useCallback(
    (err: unknown) => showToast(err instanceof Error ? err.message : String(err), 'error'),
    [showToast],
  );

  const reload = useCallback(async () => {
    const [panelsRes, itemsRes, fontsRes] = await Promise.all([
      api.getContentPanels(),
      api.getContentItems(),
      api.getContentFonts(),
    ]);
    setPanels(panelsRes.panels);
    setItems(itemsRes.items);
    setFonts(fontsRes.fonts);
  }, []);

  useEffect(() => {
    setLoading(true);
    void reload()
      .then(() => setLoadError(null))
      .catch((err: unknown) => {
        setLoadError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => setLoading(false));
  }, [reload]);

  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const contentSelectOptions = useMemo<SearchableSelectOption[]>(
    () => [
      { value: '', label: t('common.noContent') },
      ...items.map((item) => ({ value: String(item.id), label: item.name })),
    ],
    [items, t],
  );

  const setTab = (next: 'panels' | 'library') => {
    setSearchParams(next === 'library' ? { tab: 'library' } : {});
  };

  const handleCreateContent = async () => {
    setCreatingContent(true);
    try {
      const created = await api.createContentItem({
        name: t('library.newContentName'),
        layers: [createEmptyLayer(0)],
      });
      navigate(`/content/${created.id}`);
    } catch (err) {
      showError(err);
    } finally {
      setCreatingContent(false);
    }
  };

  const openCreatePanel = () => {
    setDialog({ mode: 'create' });
    setDialogName('');
    setDialogDefaultId('');
  };

  const openEditPanel = (panel: ContentPanelDto) => {
    setDialog({ mode: 'edit', panel });
    setDialogName(panel.name);
    setDialogDefaultId(panel.default_content_id != null ? String(panel.default_content_id) : '');
  };

  const closeDialog = () => {
    if (savingDialog) return;
    setDialog(null);
  };

  const handleSavePanel = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (!dialog) return;
    const name = dialogName.trim();
    if (!name) return;
    setSavingDialog(true);
    try {
      const body = {
        name,
        default_content_id: dialogDefaultId ? Number(dialogDefaultId) : null,
        sort_order: dialog.mode === 'edit' ? dialog.panel.sort_order : undefined,
      };
      if (dialog.mode === 'create') {
        const created = await api.createContentPanel(body);
        setPanels((prev) => [...prev, created]);
        setDialog(null);
        showToast(t('panels.noticeCreated'), 'success');
      } else {
        const updated = await api.updateContentPanel(dialog.panel.id, body);
        setPanels((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        setDialog(null);
        showToast(t('panels.noticeUpdated'), 'success');
      }
    } catch (err) {
      showError(err);
    } finally {
      setSavingDialog(false);
    }
  };

  const handleShowNow = async (panel: ContentPanelDto, rawValue: string) => {
    setBusyPanelId(panel.id);
    try {
      const updated = await api.showContentOnPanel(
        panel.id,
        rawValue ? Number(rawValue) : null,
      );
      setPanels((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      showToast(t('panels.noticeShown'), 'success');
    } catch (err) {
      showError(err);
    } finally {
      setBusyPanelId(null);
    }
  };

  const handleResetDefault = async (panel: ContentPanelDto) => {
    setBusyPanelId(panel.id);
    try {
      const updated = await api.resetContentPanelDefault(panel.id);
      setPanels((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      showToast(t('panels.noticeReset'), 'success');
    } catch (err) {
      showError(err);
    } finally {
      setBusyPanelId(null);
    }
  };

  const handleDeletePanel = async () => {
    if (!deletePanelTarget) return;
    const id = deletePanelTarget.id;
    setDeleting(true);
    try {
      await api.deleteContentPanel(id);
      setPanels((prev) => prev.filter((p) => p.id !== id));
      setDeletePanelTarget(null);
      showToast(t('panels.noticeDeleted'), 'success');
    } catch (err) {
      showError(err);
    } finally {
      setDeleting(false);
    }
  };

  const handleDuplicateContent = async (item: ContentItemDto) => {
    if (duplicatingItemId != null) return;
    setDuplicatingItemId(item.id);
    try {
      const copy = await api.duplicateContentItem(item.id);
      navigate(`/content/${copy.id}`);
    } catch (err) {
      showError(err);
      setDuplicatingItemId(null);
    }
  };

  const handleDeleteContent = async () => {
    if (!deleteItemTarget) return;
    const id = deleteItemTarget.id;
    setDeleting(true);
    try {
      await api.deleteContentItem(id);
      setDeleteItemTarget(null);
      await reload();
      showToast(t('library.noticeDeleted'), 'success');
    } catch (err) {
      showError(err);
    } finally {
      setDeleting(false);
    }
  };

  const copyUrl = async (panel: ContentPanelDto) => {
    const copied = await copyTextToClipboard(getContentPanelOverlayUrl(panel.key));
    showToast(t(copied ? 'actions.copied' : 'actions.copyError'), copied ? 'success' : 'error');
  };

  return (
    <>
      {toastPortal}
      <div className="pb-10">
        <PageHeader
          title={t('title')}
          description={t('description')}
          actions={
            tab === 'library' ? (
              <button
                type="button"
                onClick={() => void handleCreateContent()}
                disabled={creatingContent}
                className={buttonClassName({ variant: 'primary', className: 'w-full sm:w-auto' })}
              >
                {creatingContent ? (
                  t('actions.creating')
                ) : (
                  <>
                    <PlusIcon className="h-4 w-4" />
                    {t('actions.newContent')}
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={openCreatePanel}
                className={buttonClassName({ variant: 'primary', className: 'w-full sm:w-auto' })}
              >
                <PlusIcon className="h-4 w-4" />
                {t('actions.newPanel')}
              </button>
            )
          }
        />

        <div className={PAGE_CONTENT_CLASS}>
          <div
            role="tablist"
            aria-label={t('tabs.label')}
            className="mb-5 inline-flex rounded-lg border border-surface/60 bg-bg-soft p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'panels'}
              onClick={() => setTab('panels')}
              className={
                'rounded-md px-3 py-1.5 text-sm font-medium transition-colors ' +
                (tab === 'panels'
                  ? 'bg-accent-strong text-white'
                  : 'text-text-muted hover:text-text')
              }
            >
              {t('tabs.panels')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'library'}
              onClick={() => setTab('library')}
              className={
                'rounded-md px-3 py-1.5 text-sm font-medium transition-colors ' +
                (tab === 'library'
                  ? 'bg-accent-strong text-white'
                  : 'text-text-muted hover:text-text')
              }
            >
              {t('tabs.library')}
            </button>
          </div>

          {loading ? (
            <div role="status" aria-live="polite" className="space-y-3">
              <span className="sr-only">{t('loading')}</span>
              {[0, 1].map((index) => (
                <div
                  key={index}
                  aria-hidden="true"
                  className="h-40 animate-pulse rounded-xl border border-surface/40 bg-bg-soft/50"
                />
              ))}
            </div>
          ) : loadError ? (
            <EmptyState
              icon={<ContentPanelsIcon className="h-5 w-5" />}
              title={t('loadError')}
              description={loadError}
              action={
                <button
                  type="button"
                  onClick={() => {
                    setLoading(true);
                    void reload()
                      .then(() => setLoadError(null))
                      .catch((err: unknown) => setLoadError(err instanceof Error ? err.message : String(err)))
                      .finally(() => setLoading(false));
                  }}
                  className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                >
                  {t('actions.retry')}
                </button>
              }
            />
          ) : tab === 'panels' ? (
            panels.length === 0 ? (
              <EmptyState
                icon={<ContentPanelsIcon className="h-5 w-5" />}
                title={t('panels.emptyTitle')}
                description={t('panels.emptyDescription')}
                action={
                  <button
                    type="button"
                    onClick={openCreatePanel}
                    className={buttonClassName({ variant: 'primary' })}
                  >
                    <PlusIcon className="h-4 w-4" />
                    {t('actions.newPanel')}
                  </button>
                }
              />
            ) : (
              <div className="space-y-4">
                <p className="rounded-lg border border-surface/50 bg-bg-soft/50 px-3 py-2 text-sm text-text-muted">
                  {t('panels.hint')}
                </p>
                <ul className="grid gap-4 xl:grid-cols-2">
                  {panels.map((panel) => {
                    const currentItem =
                      panel.current_content_id != null
                        ? itemsById.get(panel.current_content_id) ?? null
                        : null;
                    const url = getContentPanelOverlayUrl(panel.key);
                    const busy = busyPanelId === panel.id;
                    const originLabel =
                      panel.current_origin === 'manual'
                        ? t('panels.originManual')
                        : panel.current_origin === 'preset'
                          ? t('panels.originPreset')
                          : panel.current_origin === 'default'
                            ? t('panels.originDefault')
                            : null;
                    return (
                      <li
                        key={panel.id}
                        className="overflow-hidden rounded-xl border border-surface/60 bg-bg-soft/60"
                      >
                        <div className="grid gap-0 sm:grid-cols-[220px_minmax(0,1fr)]">
                          <div className="relative flex min-h-[124px] items-center justify-center bg-black/40">
                            {currentItem ? (
                              <ContentStage
                                backgroundUrl={currentItem.background_url}
                                layers={currentItem.layers}
                                fonts={fontsForItem(currentItem, fonts)}
                                showTransparencyGrid
                              />
                            ) : (
                              <span className="px-4 text-center text-xs text-text-muted">
                                {t('common.noContent')}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 p-4">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h2 className="truncate text-base font-semibold text-text">
                                  {panel.name}
                                </h2>
                                <p className="mt-0.5 text-xs text-text-muted">
                                  {t('panels.defaultContent')}:{' '}
                                  {panel.default_content_name ?? t('common.noContent')}
                                </p>
                              </div>
                              <CardActionMenu
                                triggerLabel={t('panels.menuLabel', { name: panel.name })}
                                menuLabel={t('panels.menuLabel', { name: panel.name })}
                                items={[
                                  {
                                    key: 'edit',
                                    type: 'button',
                                    label: t('panels.editAction'),
                                    onSelect: () => openEditPanel(panel),
                                  },
                                  {
                                    key: 'reset',
                                    type: 'button',
                                    label: t('panels.resetDefault'),
                                    onSelect: () => void handleResetDefault(panel),
                                    disabled: busy,
                                  },
                                  { key: 'sep', type: 'separator' },
                                  {
                                    key: 'delete',
                                    type: 'button',
                                    label: t('panels.deleteAction'),
                                    danger: true,
                                    onSelect: () => setDeletePanelTarget(panel),
                                  },
                                ]}
                              />
                            </div>

                            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                              <span className="rounded-full bg-surface px-2 py-0.5 text-text">
                                {panel.current_content_name ?? t('common.noContent')}
                              </span>
                              {originLabel ? (
                                <span className="text-text-muted">{originLabel}</span>
                              ) : null}
                              <span
                                className={
                                  panel.connected_clients > 0
                                    ? 'text-emerald-300'
                                    : 'text-text-muted'
                                }
                              >
                                {panel.connected_clients > 0
                                  ? t('panels.connected', { count: panel.connected_clients })
                                  : t('panels.notConnected')}
                              </span>
                            </div>

                            <div className="mt-3">
                              <label
                                htmlFor={`content-panel-current-${panel.id}`}
                                className="block text-xs text-text-muted"
                              >
                                {t('panels.showNowLabel', { name: panel.name })}
                              </label>
                              <SearchableSelect
                                id={`content-panel-current-${panel.id}`}
                                value={
                                  panel.current_content_id != null
                                    ? String(panel.current_content_id)
                                    : ''
                                }
                                options={contentSelectOptions}
                                onChange={(value) => void handleShowNow(panel, value)}
                                disabled={busy}
                                searchPlaceholder={t('common.searchContentPlaceholder')}
                                searchLabel={t('common.searchContentLabel')}
                                noResultsLabel={t('common.searchContentNoResults')}
                                optionsLabel={t('common.searchContentOptionsLabel')}
                                className="mt-1"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="border-t border-surface/50 bg-bg/40 p-4">
                          <label className="block text-xs text-text-muted">
                            {t('panels.urlLabel', { name: panel.name })}
                            <div className="mt-1 flex flex-col gap-2 sm:flex-row">
                              <input
                                type="text"
                                readOnly
                                value={url}
                                onFocus={(event) => event.currentTarget.select()}
                                className={FIELD_CLASS + ' font-mono text-xs'}
                              />
                              <div className="flex shrink-0 gap-2">
                                <button
                                  type="button"
                                  onClick={() => void copyUrl(panel)}
                                  className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                                >
                                  {t('actions.copyUrl')}
                                </button>
                                <a
                                  href={panel.url_path}
                                  target="_blank"
                                  rel="noreferrer"
                                  className={buttonClassName({ variant: 'ghost', size: 'sm' })}
                                >
                                  {t('actions.open')}
                                </a>
                              </div>
                            </div>
                          </label>
                          <p className="mt-2 text-xs text-text-muted">{t('panels.setupHint')}</p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )
          ) : items.length === 0 ? (
            <EmptyState
              icon={<ContentPanelsIcon className="h-5 w-5" />}
              title={t('library.emptyTitle')}
              description={t('library.emptyDescription')}
              action={
                <button
                  type="button"
                  onClick={() => void handleCreateContent()}
                  disabled={creatingContent}
                  className={buttonClassName({ variant: 'primary' })}
                >
                  <PlusIcon className="h-4 w-4" />
                  {creatingContent ? t('actions.creating') : t('actions.newContent')}
                </button>
              }
            />
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((item) => {
                return (
                  <li
                    key={item.id}
                    className="overflow-hidden rounded-xl border border-surface/60 bg-bg-soft/60"
                  >
                    <Link
                      to={`/content/${item.id}`}
                      className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                      aria-label={t('library.editAction') + ': ' + item.name}
                    >
                      <ContentStage
                        backgroundUrl={item.background_url}
                        layers={item.layers}
                        fonts={fontsForItem(item, fonts)}
                        showTransparencyGrid
                      />
                    </Link>
                    <div className="flex items-start justify-between gap-2 p-4">
                      <div className="min-w-0">
                        <h2 className="truncate text-sm font-semibold text-text">{item.name}</h2>
                        <p className="mt-1 text-xs text-text-muted">
                          {t('library.layersCount', { count: item.layers.length })}
                        </p>
                        {!item.background_url ? (
                          <p className="mt-0.5 text-xs text-amber-300">
                            {t('library.noBackground')}
                          </p>
                        ) : null}
                      </div>
                      <CardActionMenu
                        triggerLabel={t('library.menuLabel', { name: item.name })}
                        menuLabel={t('library.menuLabel', { name: item.name })}
                        items={[
                          {
                            key: 'edit',
                            type: 'link',
                            label: t('actions.edit'),
                            to: `/content/${item.id}`,
                          },
                          {
                            key: 'duplicate',
                            type: 'button',
                            label:
                              duplicatingItemId === item.id
                                ? t('actions.duplicating')
                                : t('library.duplicateAction'),
                            disabled: duplicatingItemId === item.id,
                            onSelect: () => void handleDuplicateContent(item),
                          },
                          { key: 'sep', type: 'separator' },
                          {
                            key: 'delete',
                            type: 'button',
                            label: t('library.deleteAction'),
                            danger: true,
                            onSelect: () => setDeleteItemTarget(item),
                          },
                        ]}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {dialog ? (
        <ShortFormDialog
          title={
            dialog.mode === 'create' ? t('panels.dialogCreateTitle') : t('panels.dialogEditTitle')
          }
          description={t('panels.dialogDescription')}
          submitLabel={
            dialog.mode === 'create' ? t('panels.createSubmit') : t('panels.saveSubmit')
          }
          busyLabel={t('actions.saving')}
          cancelLabel={t('actions.cancel')}
          busy={savingDialog}
          submitDisabled={!dialogName.trim()}
          onCancel={closeDialog}
          onSubmit={() => void handleSavePanel()}
        >
          <div className="space-y-3">
            <label className="block text-sm">
              <span className="text-text-muted">{t('panels.nameLabel')}</span>
              <input
                type="text"
                value={dialogName}
                maxLength={100}
                onChange={(event) => setDialogName(event.target.value)}
                placeholder={t('panels.namePlaceholder')}
                className={'mt-1 ' + FIELD_CLASS}
              />
            </label>
            <div className="block text-sm">
              <label
                htmlFor="content-panel-default-content"
                className="text-text-muted"
              >
                {t('panels.defaultLabel')}
              </label>
              <SearchableSelect
                id="content-panel-default-content"
                value={dialogDefaultId}
                options={contentSelectOptions}
                onChange={setDialogDefaultId}
                disabled={savingDialog}
                searchPlaceholder={t('common.searchContentPlaceholder')}
                searchLabel={t('common.searchContentLabel')}
                noResultsLabel={t('common.searchContentNoResults')}
                optionsLabel={t('common.searchContentOptionsLabel')}
                className="mt-1"
              />
              <span className="mt-1 block text-xs leading-5 text-text-muted">
                {t('panels.defaultHint')}
              </span>
            </div>
          </div>
        </ShortFormDialog>
      ) : null}

      {deletePanelTarget ? (
        <ConfirmDialog
          title={t('panels.deleteTitle')}
          description={t('panels.deleteDescription', { name: deletePanelTarget.name })}
          confirmLabel={t('panels.deleteConfirm')}
          cancelLabel={t('actions.cancel')}
          busyLabel={t('actions.deleting')}
          busy={deleting}
          onCancel={() => {
            if (!deleting) setDeletePanelTarget(null);
          }}
          onConfirm={() => void handleDeletePanel()}
        />
      ) : null}

      {deleteItemTarget ? (
        <ConfirmDialog
          title={t('library.deleteTitle')}
          description={t('library.deleteDescription', { name: deleteItemTarget.name })}
          confirmLabel={t('library.deleteConfirm')}
          cancelLabel={t('actions.cancel')}
          busyLabel={t('actions.deleting')}
          busy={deleting}
          onCancel={() => {
            if (!deleting) setDeleteItemTarget(null);
          }}
          onConfirm={() => void handleDeleteContent()}
        />
      ) : null}
    </>
  );
}
