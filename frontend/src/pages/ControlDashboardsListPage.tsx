import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { useTopCenterToast } from '../components/TopCenterToast';
import { PanelIcon } from '../components/navigation/navIcons';
import EmptyState from '../components/ui/EmptyState';
import PageHeader from '../components/ui/PageHeader';
import SearchField, { SearchIcon } from '../components/ui/SearchField';
import { buttonClassName } from '../components/ui/buttonStyles';
import { PAGE_CONTENT_CLASS } from '../components/ui/pageLayout';
import { useDismissOnOutsidePointerDown } from '../hooks/useDismissOnOutsidePointerDown';
import { api, type ControlDashboardSummary } from '../lib/api';

const MENU_ITEM_CLASS =
  'flex w-full items-center rounded-md px-2.5 py-2 text-left text-sm text-text-muted transition-colors hover:bg-surface-soft hover:text-text focus-visible:bg-surface-soft focus-visible:text-text focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent disabled:hover:text-text-muted';

const MENU_ITEM_DANGER_CLASS =
  'flex w-full items-center rounded-md px-2.5 py-2 text-left text-sm text-red-300 transition-colors hover:bg-red-500/10 hover:text-red-200 focus-visible:bg-red-500/10 focus-visible:text-red-200 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent disabled:hover:text-red-300';

export default function ControlDashboardsListPage() {
  const { t, i18n } = useTranslation('panels');
  const navigate = useNavigate();
  const { showToast, toastPortal } = useTopCenterToast();
  const [dashboards, setDashboards] = useState<ControlDashboardSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState('');
  const [renameTarget, setRenameTarget] = useState<ControlDashboardSummary | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renaming, setRenaming] = useState(false);
  const renameReturnFocusRef = useRef<HTMLElement | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ControlDashboardSummary | null>(null);
  const deleteReturnFocusRef = useRef<HTMLElement | null>(null);

  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.resolvedLanguage || i18n.language || 'en', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    [i18n.language, i18n.resolvedLanguage],
  );

  const showError = useCallback(
    (err: unknown) => {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    },
    [showToast],
  );

  const reload = useCallback(async () => {
    const res = await api.getControlDashboards();
    setDashboards(res.dashboards);
  }, []);

  useEffect(() => {
    setLoading(true);
    void reload()
      .catch(showError)
      .finally(() => setLoading(false));
  }, [reload, showError]);

  const handleCreate = async () => {
    setCreating(true);
    try {
      const created = await api.createControlDashboard({ name: t('defaultName') });
      navigate(`/panel/${created.id}`);
    } catch (err) {
      showError(err);
    } finally {
      setCreating(false);
    }
  };

  const openDelete = (dashboard: ControlDashboardSummary, trigger: HTMLButtonElement | null) => {
    if (dashboards.length <= 1) {
      showToast(t('delete.keepOne'), 'error');
      return;
    }
    deleteReturnFocusRef.current = trigger;
    setDeleteTarget(dashboard);
  };

  const closeDelete = () => {
    if (deletingId != null) return;
    setDeleteTarget(null);
    const target = deleteReturnFocusRef.current;
    window.requestAnimationFrame(() => target?.focus());
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    setDeletingId(id);
    try {
      await api.deleteControlDashboard(id);
      setDashboards((prev) => prev.filter((d) => d.id !== id));
      setDeleteTarget(null);
    } catch (err) {
      showError(err);
    } finally {
      setDeletingId(null);
    }
  };

  const handleDuplicate = async (source: ControlDashboardSummary) => {
    if (duplicatingId != null) return;
    setDuplicatingId(source.id);

    const existingNames = new Set(
      dashboards.map((dashboard) => dashboard.name.trim().toLocaleLowerCase()),
    );
    let copyName: string = t('duplicate.name', { name: source.name });
    if (existingNames.has(copyName.trim().toLocaleLowerCase())) {
      let index = 2;
      do {
        copyName = t('duplicate.numberedName', { name: source.name, index: String(index) });
        index += 1;
      } while (existingNames.has(copyName.trim().toLocaleLowerCase()));
    }

    try {
      const copy = await api.duplicateControlDashboard(source.id, { name: copyName });
      navigate(`/panel/${copy.id}?edit=1`);
    } catch (err) {
      showError(err);
      setDuplicatingId(null);
    }
  };

  const openRename = (dashboard: ControlDashboardSummary, trigger: HTMLButtonElement | null) => {
    renameReturnFocusRef.current = trigger;
    setRenameValue(dashboard.name);
    setRenameTarget(dashboard);
  };

  const closeRename = () => {
    if (renaming) return;
    setRenameTarget(null);
    const target = renameReturnFocusRef.current;
    window.requestAnimationFrame(() => target?.focus());
  };

  const handleRenameSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!renameTarget) return;
    const nextName = renameValue.trim();
    if (!nextName) return;

    if (nextName === renameTarget.name) {
      closeRename();
      return;
    }

    setRenaming(true);
    try {
      const updated = await api.updateControlDashboard(renameTarget.id, { name: nextName });
      setDashboards((prev) =>
        prev.map((dashboard) =>
          dashboard.id === updated.id ? { ...dashboard, ...updated } : dashboard,
        ),
      );
      setRenameTarget(null);
      showToast(t('toast.renamed', { name: updated.name }), 'success');
      const target = renameReturnFocusRef.current;
      window.requestAnimationFrame(() => target?.focus());
    } catch (err) {
      showError(err);
    } finally {
      setRenaming(false);
    }
  };

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return dashboards;
    return dashboards.filter((d) => d.name.toLowerCase().includes(query));
  }, [dashboards, search]);

  const createButton = (className = '') => (
    <button
      type="button"
      onClick={() => void handleCreate()}
      disabled={creating}
      className={buttonClassName({ variant: 'primary', className })}
    >
      {creating ? (
        t('actions.creating')
      ) : (
        <>
          <PlusIcon className="h-4 w-4" />
          {t('actions.new')}
        </>
      )}
    </button>
  );

  return (
    <>
      {toastPortal}
      <div className="pb-10">
        <PageHeader
          title={t('title')}
          description={t('description')}
          actions={createButton('w-full sm:w-auto')}
        />

        <div className={PAGE_CONTENT_CLASS}>
          {loading ? (
            <PanelsSkeleton label={t('loading')} />
          ) : dashboards.length === 0 ? (
            <EmptyState
              icon={<PanelIcon className="h-5 w-5" />}
              title={t('empty.title')}
              description={t('empty.description')}
              action={createButton()}
            />
          ) : (
            <>
              <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <SearchField
                  value={search}
                  onChange={setSearch}
                  placeholder={t('search.placeholder')}
                  ariaLabel={t('search.label')}
                  clearLabel={t('actions.clearSearch')}
                  className="w-full sm:max-w-sm"
                />
                <p
                  className="text-sm text-text-muted sm:ml-auto"
                  aria-live="polite"
                >
                  {t('count', { count: filtered.length })}
                </p>
              </div>

              {filtered.length === 0 ? (
                <EmptyState
                  icon={<SearchIcon className="h-5 w-5" />}
                  title={t('noResults.title')}
                  description={t('noResults.description', { query: search.trim() })}
                  action={
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                    >
                      {t('actions.clearSearch')}
                    </button>
                  }
                />
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {filtered.map((dashboard) => {
                    const isDeleting = deletingId === dashboard.id;
                    const isDuplicating = duplicatingId === dashboard.id;
                    const isLastPanel = dashboards.length <= 1;
                    return (
                      <li key={dashboard.id}>
                        <article className="flex h-full flex-col rounded-xl border border-surface/60 bg-bg-soft/60 p-4 transition-colors hover:border-accent/35 hover:bg-bg-soft">
                          <div className="flex items-start gap-3">
                            <span
                              aria-hidden="true"
                              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-surface/60 bg-surface/20 text-accent-highlight"
                            >
                              <PanelIcon className="h-[18px] w-[18px]" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <h2 className="truncate text-base font-semibold leading-6 tracking-tight text-text">
                                <Link
                                  to={`/panel/${dashboard.id}`}
                                  aria-label={t('card.openLabel', { name: dashboard.name })}
                                  className="rounded-sm outline-none transition-colors hover:text-accent-highlight focus-visible:ring-2 focus-visible:ring-accent/70"
                                >
                                  {dashboard.name}
                                </Link>
                              </h2>
                              <p className="mt-0.5 text-xs text-text-muted">
                                {t('card.updated', {
                                  date: formatUpdatedAt(dashboard.updated_at, dateFormatter),
                                })}
                              </p>
                            </div>
                          </div>

                          <div className="mt-5 flex items-center justify-end gap-1.5 border-t border-surface/40 pt-3">
                            <Link
                              to={`/panel/${dashboard.id}`}
                              className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                            >
                              {t('actions.open')}
                            </Link>
                            <PanelCardMenu
                              dashboard={dashboard}
                              isLastPanel={isLastPanel}
                              deleting={isDeleting}
                              duplicating={isDuplicating}
                              onDuplicate={(item) => void handleDuplicate(item)}
                              onRename={openRename}
                              onDelete={openDelete}
                            />
                          </div>
                        </article>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </div>
      </div>

      {renameTarget ? (
        <RenamePanelDialog
          name={renameValue}
          saving={renaming}
          onNameChange={setRenameValue}
          onCancel={closeRename}
          onSubmit={(event) => void handleRenameSubmit(event)}
        />
      ) : null}

      {deleteTarget ? (
        <DeletePanelDialog
          name={deleteTarget.name}
          deleting={deletingId === deleteTarget.id}
          onCancel={closeDelete}
          onConfirm={() => void handleDeleteConfirm()}
        />
      ) : null}
    </>
  );
}

interface PanelCardMenuProps {
  dashboard: ControlDashboardSummary;
  isLastPanel: boolean;
  deleting: boolean;
  duplicating: boolean;
  onDuplicate: (dashboard: ControlDashboardSummary) => void;
  onRename: (dashboard: ControlDashboardSummary, trigger: HTMLButtonElement | null) => void;
  onDelete: (dashboard: ControlDashboardSummary, trigger: HTMLButtonElement | null) => void;
}

function PanelCardMenu({
  dashboard,
  isLastPanel,
  deleting,
  duplicating,
  onDuplicate,
  onRename,
  onDelete,
}: PanelCardMenuProps) {
  const { t } = useTranslation('panels');
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useDismissOnOutsidePointerDown(
    open,
    () => setOpen(false),
    (target) => Boolean(containerRef.current?.contains(target)),
  );

  useEffect(() => {
    if (!open) return;
    const firstItem = menuRef.current?.querySelector<HTMLElement>(
      '[role="menuitem"]:not([disabled])',
    );
    firstItem?.focus();

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') triggerRef.current?.focus();
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [open]);

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled])',
      ) ?? [],
    );
    if (items.length === 0) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const nextIndex =
      currentIndex < 0
        ? delta > 0
          ? 0
          : items.length - 1
        : (currentIndex + delta + items.length) % items.length;
    items[nextIndex]?.focus();
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('actions.more', { name: dashboard.name })}
        title={t('actions.more', { name: dashboard.name })}
        onClick={() => setOpen((current) => !current)}
        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-surface/70 bg-bg-soft text-text-muted transition-colors hover:border-accent/50 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
      >
        <MoreIcon className="h-4 w-4" />
      </button>

      {open ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label={t('actions.menuLabel')}
          onKeyDown={handleMenuKeyDown}
          className="absolute right-0 top-full z-30 mt-1.5 w-48 rounded-lg border border-surface/70 bg-bg-soft p-1 shadow-xl shadow-black/40"
        >
          <Link
            role="menuitem"
            to={`/panel/${dashboard.id}?edit=1`}
            onClick={() => setOpen(false)}
            className={MENU_ITEM_CLASS}
          >
            {t('actions.editLayout')}
          </Link>
          <button
            role="menuitem"
            type="button"
            disabled={duplicating}
            onClick={() => {
              setOpen(false);
              onDuplicate(dashboard);
            }}
            className={MENU_ITEM_CLASS}
          >
            {duplicating ? t('actions.duplicating') : t('actions.duplicate')}
          </button>
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              setOpen(false);
              onRename(dashboard, triggerRef.current);
            }}
            className={MENU_ITEM_CLASS}
          >
            {t('actions.rename')}
          </button>
          <div role="separator" className="my-1 border-t border-surface/50" />
          <button
            role="menuitem"
            type="button"
            disabled={deleting || isLastPanel}
            title={isLastPanel ? t('delete.keepOne') : undefined}
            onClick={() => {
              setOpen(false);
              onDelete(dashboard, triggerRef.current);
            }}
            className={MENU_ITEM_DANGER_CLASS}
          >
            {deleting ? t('actions.deleting') : t('actions.delete')}
          </button>
        </div>
      ) : null}
    </div>
  );
}

interface RenamePanelDialogProps {
  name: string;
  saving: boolean;
  onNameChange: (value: string) => void;
  onCancel: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

const DIALOG_FOCUSABLE =
  'input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])';

function RenamePanelDialog({
  name,
  saving,
  onNameChange,
  onCancel,
  onSubmit,
}: RenamePanelDialogProps) {
  const { t } = useTranslation('panels');
  const titleId = useId();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!saving) onCancel();
        return;
      }
      if (event.key !== 'Tab') return;

      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(DIALOG_FOCUSABLE),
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
  }, [onCancel, saving]);

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        disabled={saving}
        onClick={onCancel}
        className="absolute inset-0 cursor-default bg-black/70"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative w-full max-w-md rounded-xl border border-surface/70 bg-bg-soft p-5 shadow-2xl"
      >
        <form onSubmit={onSubmit}>
          <h2 id={titleId} className="text-lg font-semibold tracking-tight text-text">
            {t('rename.title')}
          </h2>
          <p className="mt-1 text-sm leading-6 text-text-muted">{t('rename.description')}</p>

          <label htmlFor={inputId} className="mt-4 block">
            <span className="mb-1.5 block text-xs font-medium text-text-muted">
              {t('rename.label')}
            </span>
            <input
              ref={inputRef}
              id={inputId}
              type="text"
              value={name}
              onChange={(event) => onNameChange(event.target.value)}
              disabled={saving}
              autoComplete="off"
              className="h-10 w-full rounded-lg border border-surface/70 bg-bg px-3 text-sm text-text outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-60"
            />
          </label>

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className={buttonClassName({ variant: 'secondary', size: 'sm' })}
            >
              {t('rename.cancel')}
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className={buttonClassName({ variant: 'primary', size: 'sm' })}
            >
              {saving ? t('rename.saving') : t('rename.save')}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

interface DeletePanelDialogProps {
  name: string;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

const DELETE_DIALOG_FOCUSABLE =
  'button:not([disabled]), [tabindex]:not([tabindex="-1"])';

function DeletePanelDialog({
  name,
  deleting,
  onCancel,
  onConfirm,
}: DeletePanelDialogProps) {
  const { t } = useTranslation('panels');
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!deleting) onCancel();
        return;
      }
      if (event.key !== 'Tab') return;

      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(DELETE_DIALOG_FOCUSABLE),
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
  }, [deleting, onCancel]);

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        disabled={deleting}
        onClick={onCancel}
        className="absolute inset-0 cursor-default bg-black/70"
      />
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="relative w-full max-w-md rounded-xl border border-surface/70 bg-bg-soft p-5 shadow-2xl"
      >
        <h2 id={titleId} className="text-lg font-semibold tracking-tight text-text">
          {t('delete.title')}
        </h2>
        <p id={descriptionId} className="mt-1 text-sm leading-6 text-text-muted">
          {t('delete.description', { name })}
        </p>

        <div className="mt-5 flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={deleting}
            className={buttonClassName({ variant: 'secondary', size: 'sm' })}
          >
            {t('delete.cancel')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={deleting}
            className={buttonClassName({ variant: 'dangerSolid', size: 'sm' })}
          >
            {deleting ? t('delete.deleting') : t('delete.confirm')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function PanelsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div className="grid gap-3 sm:grid-cols-2" aria-hidden="true">
        {[0, 1, 2, 3].map((item) => (
          <div
            key={item}
            className="rounded-xl border border-surface/40 bg-bg-soft/40 p-4"
          >
            <div className="flex gap-3">
              <div className="h-10 w-10 animate-pulse rounded-lg bg-surface/40" />
              <div className="flex-1 space-y-2.5 pt-1">
                <div className="h-3.5 w-2/3 animate-pulse rounded bg-surface/40" />
                <div className="h-2.5 w-1/3 animate-pulse rounded bg-surface/30" />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-surface/30 pt-3">
              <div className="h-9 w-16 animate-pulse rounded-lg bg-surface/25" />
              <div className="h-9 w-9 animate-pulse rounded-lg bg-surface/30" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function formatUpdatedAt(value: string, formatter: Intl.DateTimeFormat): string {
  const date = new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z');
  if (Number.isNaN(date.getTime())) return value;
  return formatter.format(date);
}

function PlusIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth="2"
    >
      <path d="M10 4v12M4 10h12" />
    </svg>
  );
}

function MoreIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="currentColor"
    >
      <circle cx="4.5" cy="10" r="1.4" />
      <circle cx="10" cy="10" r="1.4" />
      <circle cx="15.5" cy="10" r="1.4" />
    </svg>
  );
}
