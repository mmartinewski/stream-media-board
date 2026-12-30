import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import MacroEditModal from '../components/MacroEditModal';
import { useTopCenterToast } from '../components/TopCenterToast';
import { MacrosIcon } from '../components/navigation/navIcons';
import EmptyState from '../components/ui/EmptyState';
import PageHeader from '../components/ui/PageHeader';
import SearchField, { SearchIcon } from '../components/ui/SearchField';
import { PlusIcon } from '../components/ui/icons';
import { buttonClassName } from '../components/ui/buttonStyles';
import { PAGE_CONTENT_CLASS } from '../components/ui/pageLayout';
import { api, type MacroDto } from '../lib/api';

type MacroModalState =
  | { mode: 'create' }
  | { mode: 'edit'; macro: MacroDto }
  | null;

export default function MacrosPage() {
  const { t } = useTranslation('macros');
  const [macros, setMacros] = useState<MacroDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [showConnection, setShowConnection] = useState(false);
  const [connectedClients, setConnectedClients] = useState<number | null>(null);
  const [wsPath, setWsPath] = useState('/ws/advss');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState<MacroModalState>(null);
  const modalReturnFocusRef = useRef<HTMLElement | null>(null);
  const { showToast, toastPortal } = useTopCenterToast();

  const showError = useCallback(
    (err: unknown) => {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    },
    [showToast],
  );

  const loadMacros = useCallback(async () => {
    try {
      const res = await api.getMacros();
      setMacros(res.macros);
    } catch (err) {
      showError(err);
    }
  }, [showError]);

  const refreshStatus = useCallback(async () => {
    try {
      const status = await api.getAdvssStatus();
      setConnectedClients(status.connected_clients);
      setWsPath(status.path);
      setStatusError(null);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    void loadMacros().finally(() => setLoading(false));
  }, [loadMacros]);

  useEffect(() => {
    if (!showConnection) return;
    void refreshStatus();
    const id = window.setInterval(() => {
      void refreshStatus();
    }, 3000);
    return () => window.clearInterval(id);
  }, [refreshStatus, showConnection]);

  const openModal = (next: Exclude<MacroModalState, null>) => {
    modalReturnFocusRef.current = document.activeElement as HTMLElement | null;
    setModal(next);
  };

  const closeModal = () => {
    setModal(null);
    const target = modalReturnFocusRef.current;
    window.requestAnimationFrame(() => target?.focus());
  };

  const send = async (macro: MacroDto) => {
    if (busyId != null) return;
    setBusyId(macro.id);
    try {
      const res = await api.sendAdvssMessage(macro.event_message);
      if (showConnection) {
        setConnectedClients(res.connected_clients);
      }
      if (res.sent === 0) {
        showToast(
          t('toast.noClients', { url: `ws://127.0.0.1:3847${wsPath}` }),
          'error',
        );
      }
    } catch (err) {
      showError(err);
    } finally {
      setBusyId(null);
    }
  };

  const filteredMacros = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return macros;
    return macros.filter(
      (macro) =>
        macro.name.toLowerCase().includes(query) ||
        macro.event_message.toLowerCase().includes(query),
    );
  }, [macros, search]);

  const connected = (connectedClients ?? 0) > 0;
  const busy = busyId != null;

  const createButton = (className = '') => (
    <button
      type="button"
      onClick={() => openModal({ mode: 'create' })}
      className={buttonClassName({ variant: 'primary', className })}
    >
      <PlusIcon className="h-4 w-4" />
      {t('actions.new')}
    </button>
  );

  return (
    <>
      {toastPortal}
      <div className="pb-10">
        <PageHeader
          title={t('title')}
          description={t('description')}
          actions={
            <>
              <button
                type="button"
                onClick={() => setShowConnection((open) => !open)}
                aria-expanded={showConnection}
                className={buttonClassName({
                  variant: 'secondary',
                  className: 'flex-1 sm:flex-none',
                })}
              >
                {showConnection ? t('actions.hideConnection') : t('actions.connection')}
              </button>
              {createButton('flex-1 sm:flex-none')}
            </>
          }
        />

        <div className={PAGE_CONTENT_CLASS}>
          {showConnection ? (
            <section className="mb-5 rounded-xl border border-surface/60 bg-bg-soft/60 p-4">
              {statusError ? (
                <p className="text-sm text-red-300">
                  {t('connection.error', { message: statusError })}
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span
                      aria-hidden="true"
                      className={
                        'h-2 w-2 rounded-full ' +
                        (connected
                          ? 'bg-emerald-400'
                          : connectedClients == null
                            ? 'animate-pulse bg-amber-400'
                            : 'bg-zinc-500')
                      }
                    />
                    <p className="text-sm font-medium text-text">
                      {connectedClients == null
                        ? t('connection.checking')
                        : connected
                          ? t('connection.connected', { count: connectedClients })
                          : t('connection.disconnected')}
                    </p>
                  </div>
                  <p className="mt-2 font-mono text-xs text-text-muted">
                    ws://127.0.0.1:3847{wsPath}
                  </p>
                  <p className="mt-1 text-xs text-text-muted">{t('connection.hint')}</p>
                </>
              )}
            </section>
          ) : null}

          {loading ? (
            <MacrosSkeleton label={t('loading')} />
          ) : macros.length === 0 ? (
            <EmptyState
              icon={<MacrosIcon className="h-5 w-5" />}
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
                  {t('count', { count: filteredMacros.length })}
                </p>
              </div>

              {filteredMacros.length === 0 ? (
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
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                  {filteredMacros.map((macro) => {
                    const initial = macro.name.trim().charAt(0).toUpperCase() || '?';
                    const thumb = macro.thumbnail_cropped_url;
                    return (
                      <li key={macro.id} className="group relative">
                        <button
                          type="button"
                          aria-label={t('card.editLabel', { name: macro.name })}
                          title={t('card.editLabel', { name: macro.name })}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            openModal({ mode: 'edit', macro });
                          }}
                          className="absolute right-1.5 top-1.5 z-10 flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-bg/80 text-text-muted shadow-md backdrop-blur-sm transition-colors hover:border-accent/50 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                        >
                          <PencilIcon className="h-3.5 w-3.5" />
                        </button>
                        {/* Avoid <img> inside <button>: iOS Safari often fails to paint it. */}
                        <div
                          role="button"
                          tabIndex={busy ? -1 : 0}
                          aria-label={t('card.triggerLabel', { name: macro.name })}
                          aria-disabled={busy}
                          onClick={() => {
                            if (!busy) void send(macro);
                          }}
                          onKeyDown={(event) => {
                            if (busy) return;
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              void send(macro);
                            }
                          }}
                          className={
                            'flex w-full cursor-pointer flex-col overflow-hidden rounded-xl border border-surface/60 bg-bg-soft/60 text-left transition-colors hover:border-accent/50 hover:bg-bg-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ' +
                            (busy ? 'pointer-events-none opacity-60' : '')
                          }
                        >
                          <div className="relative flex aspect-square items-center justify-center overflow-hidden bg-surface-soft">
                            {thumb ? (
                              <>
                                <img
                                  src={thumb}
                                  alt=""
                                  className="absolute inset-0 h-full w-full object-cover"
                                  draggable={false}
                                  decoding="async"
                                />
                                <div className="absolute inset-0 bg-black/20" aria-hidden="true" />
                              </>
                            ) : (
                              <span
                                className="select-none text-3xl font-semibold text-text-muted/50 transition-colors group-hover:text-accent-highlight/70 sm:text-4xl"
                                aria-hidden="true"
                              >
                                {initial}
                              </span>
                            )}
                          </div>
                          <div className="px-3 py-2.5">
                            <p className="line-clamp-2 text-sm font-semibold leading-snug text-text">
                              {macro.name}
                            </p>
                            <p className="mt-0.5 truncate font-mono text-xs text-text-muted">
                              {macro.event_message}
                            </p>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </div>
      </div>

      {modal?.mode === 'create' ? (
        <MacroEditModal
          mode="create"
          onClose={closeModal}
          onSaved={(saved) => {
            setMacros((prev) => [...prev, saved]);
          }}
        />
      ) : null}

      {modal?.mode === 'edit' ? (
        <MacroEditModal
          mode="edit"
          macroId={modal.macro.id}
          initial={modal.macro}
          onClose={closeModal}
          onSaved={(saved) => {
            setMacros((prev) => prev.map((m) => (m.id === saved.id ? saved : m)));
          }}
          onDeleted={(id) => {
            setMacros((prev) => prev.filter((m) => m.id !== id));
          }}
        />
      ) : null}
    </>
  );
}

function MacrosSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5"
        aria-hidden="true"
      >
        {Array.from({ length: 10 }, (_, index) => (
          <div
            key={index}
            className="overflow-hidden rounded-xl border border-surface/40 bg-bg-soft/40"
          >
            <div className="aspect-square animate-pulse bg-surface/30" />
            <div className="space-y-2 p-3">
              <div className="h-3.5 w-2/3 animate-pulse rounded bg-surface/40" />
              <div className="h-2.5 w-1/2 animate-pulse rounded bg-surface/30" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function PencilIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    >
      <path d="M13.5 3.5a1.8 1.8 0 0 1 2.6 0l.4.4a1.8 1.8 0 0 1 0 2.6L7 16l-4 1 1-4 9.5-9.5z" />
      <path d="m12 5 3 3" />
    </svg>
  );
}
