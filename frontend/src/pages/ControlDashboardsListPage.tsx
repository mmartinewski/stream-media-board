import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { useTopCenterToast } from '../components/TopCenterToast';
import { PanelIcon } from '../components/navigation/navIcons';
import EmptyState from '../components/ui/EmptyState';
import PageHeader from '../components/ui/PageHeader';
import SearchField, { SearchIcon } from '../components/ui/SearchField';
import { buttonClassName } from '../components/ui/buttonStyles';
import { PAGE_CONTENT_CLASS } from '../components/ui/pageLayout';
import { api, type ControlDashboardSummary } from '../lib/api';

export default function ControlDashboardsListPage() {
  const { t, i18n } = useTranslation('panels');
  const navigate = useNavigate();
  const { showToast, toastPortal } = useTopCenterToast();
  const [dashboards, setDashboards] = useState<ControlDashboardSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState('');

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

  const handleDelete = async (id: number, name: string) => {
    if (dashboards.length <= 1) {
      showToast(t('delete.keepOne'), 'error');
      return;
    }
    if (!window.confirm(t('delete.confirm', { name }))) return;
    setDeletingId(id);
    try {
      await api.deleteControlDashboard(id);
      setDashboards((prev) => prev.filter((d) => d.id !== id));
    } catch (err) {
      showError(err);
    } finally {
      setDeletingId(null);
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
                            <button
                              type="button"
                              disabled={isDeleting || isLastPanel}
                              title={
                                isLastPanel
                                  ? t('delete.keepOne')
                                  : t('card.deleteLabel', { name: dashboard.name })
                              }
                              onClick={() => void handleDelete(dashboard.id, dashboard.name)}
                              className={buttonClassName({ variant: 'danger', size: 'sm' })}
                            >
                              {isDeleting ? t('actions.deleting') : t('actions.delete')}
                            </button>
                            <Link
                              to={`/panel/${dashboard.id}`}
                              className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                            >
                              {t('actions.open')}
                            </Link>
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
    </>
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
              <div className="h-9 w-16 animate-pulse rounded-lg bg-surface/30" />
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
