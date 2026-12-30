import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { useTopCenterToast } from '../components/TopCenterToast';
import { ChecklistsIcon } from '../components/navigation/navIcons';
import CardActionMenu from '../components/ui/CardActionMenu';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import EmptyState from '../components/ui/EmptyState';
import PageHeader from '../components/ui/PageHeader';
import SearchField, { SearchIcon } from '../components/ui/SearchField';
import { PlusIcon } from '../components/ui/icons';
import { buttonClassName } from '../components/ui/buttonStyles';
import { PAGE_CONTENT_CLASS } from '../components/ui/pageLayout';
import { api } from '../lib/api';
import type { TodoListSummaryDto } from '../lib/todoOverlay';

export default function ChecklistsListPage() {
  const { t } = useTranslation('checklists');
  const navigate = useNavigate();
  const [lists, setLists] = useState<TodoListSummaryDto[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TodoListSummaryDto | null>(null);
  const deleteReturnFocusRef = useRef<HTMLElement | null>(null);
  const [search, setSearch] = useState('');
  const overlayActionRef = useRef(false);
  const { showToast, toastPortal } = useTopCenterToast();

  const showError = useCallback(
    (err: unknown) => {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    },
    [showToast],
  );

  const reload = useCallback(async () => {
    const res = await api.getTodoLists();
    setLists(res.lists);
    setActiveId(res.active_todo_list_id);
  }, []);

  useEffect(() => {
    setLoading(true);
    void reload()
      .catch(showError)
      .finally(() => setLoading(false));
  }, [reload, showError]);

  const handleShow = async (id: number) => {
    if (overlayActionRef.current) return;
    overlayActionRef.current = true;
    try {
      await api.showTodoList(id);
      setActiveId(id);
    } catch (err: unknown) {
      showError(err);
    } finally {
      overlayActionRef.current = false;
    }
  };

  const handleHide = async () => {
    if (overlayActionRef.current) return;
    overlayActionRef.current = true;
    try {
      await api.hideTodoList();
      setActiveId(null);
    } catch (err: unknown) {
      showError(err);
    } finally {
      overlayActionRef.current = false;
    }
  };

  const openDelete = (list: TodoListSummaryDto, trigger: HTMLButtonElement | null) => {
    deleteReturnFocusRef.current = trigger;
    setDeleteTarget(list);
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
      await api.deleteTodoList(id);
      if (activeId === id) setActiveId(null);
      setLists((prev) => prev.filter((list) => list.id !== id));
      setDeleteTarget(null);
    } catch (err: unknown) {
      showError(err);
    } finally {
      setDeletingId(null);
    }
  };

  const handleCreate = async () => {
    setCreating(true);
    try {
      const defaultName = t('defaultName');
      const created = await api.createTodoList({
        name: defaultName,
        title: defaultName,
      });
      navigate(`/checklists/${created.id}`);
    } catch (err: unknown) {
      showError(err);
    } finally {
      setCreating(false);
    }
  };

  const filteredLists = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return lists;
    return lists.filter((list) => list.name.toLowerCase().includes(query));
  }, [lists, search]);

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
            <ChecklistsSkeleton label={t('loading')} />
          ) : lists.length === 0 ? (
            <EmptyState
              icon={<ChecklistsIcon className="h-5 w-5" />}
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
                <p className="text-sm text-text-muted sm:ml-auto" aria-live="polite">
                  {t('count', { count: filteredLists.length })}
                </p>
              </div>

              {filteredLists.length === 0 ? (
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
                  {filteredLists.map((list) => {
                    const onAir = activeId === list.id;
                    const isDeleting = deletingId === list.id;
                    return (
                      <li key={list.id}>
                        <article
                          className={
                            'flex h-full flex-col rounded-xl border p-4 transition-colors ' +
                            (onAir
                              ? 'border-emerald-400/40 bg-emerald-500/[0.04] hover:border-emerald-400/60'
                              : 'border-surface/60 bg-bg-soft/60 hover:border-accent/35 hover:bg-bg-soft')
                          }
                        >
                          <div className="flex items-start gap-3">
                            <span
                              aria-hidden="true"
                              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-surface/60 bg-surface/20 text-accent-highlight"
                            >
                              <ChecklistsIcon className="h-[18px] w-[18px]" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h2 className="min-w-0 truncate text-base font-semibold leading-6 tracking-tight text-text">
                                  <Link
                                    to={`/checklists/${list.id}`}
                                    aria-label={t('card.editLabel', { name: list.name })}
                                    className="rounded-sm outline-none transition-colors hover:text-accent-highlight focus-visible:ring-2 focus-visible:ring-accent/70"
                                  >
                                    {list.name}
                                  </Link>
                                </h2>
                                {onAir ? (
                                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                                    <span
                                      aria-hidden="true"
                                      className="h-1.5 w-1.5 rounded-full bg-emerald-400"
                                    />
                                    {t('card.onAir')}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </div>

                          <div className="mt-5 flex items-center justify-end gap-1.5 border-t border-surface/40 pt-3">
                            <button
                              type="button"
                              onClick={() => {
                                if (onAir) void handleHide();
                                else void handleShow(list.id);
                              }}
                              className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                            >
                              {onAir ? t('actions.hide') : t('actions.show')}
                            </button>
                            <CardActionMenu
                              triggerLabel={t('actions.more', { name: list.name })}
                              menuLabel={t('actions.menuLabel')}
                              items={[
                                {
                                  key: 'edit',
                                  type: 'link',
                                  label: t('actions.edit'),
                                  to: `/checklists/${list.id}`,
                                },
                                { key: 'separator', type: 'separator' },
                                {
                                  key: 'delete',
                                  type: 'button',
                                  label: isDeleting ? t('actions.deleting') : t('actions.delete'),
                                  disabled: isDeleting,
                                  danger: true,
                                  onSelect: (trigger) => openDelete(list, trigger),
                                },
                              ]}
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

      {deleteTarget ? (
        <ConfirmDialog
          title={t('delete.title')}
          description={t('delete.description', { name: deleteTarget.name })}
          confirmLabel={t('delete.confirm')}
          cancelLabel={t('delete.cancel')}
          busyLabel={t('delete.deleting')}
          busy={deletingId === deleteTarget.id}
          onCancel={closeDelete}
          onConfirm={() => void handleDeleteConfirm()}
        />
      ) : null}
    </>
  );
}

function ChecklistsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div className="grid gap-3 sm:grid-cols-2" aria-hidden="true">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="rounded-xl border border-surface/40 bg-bg-soft/40 p-4">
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
