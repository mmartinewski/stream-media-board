import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import EmptyState from '../components/ui/EmptyState';
import PageHeader from '../components/ui/PageHeader';
import { WebhookEventsIcon } from '../components/navigation/navIcons';
import { buttonClassName } from '../components/ui/buttonStyles';
import { PAGE_CONTENT_CLASS } from '../components/ui/pageLayout';
import {
  api,
  type StreamerBotWebhookEventDetail,
  type StreamerBotWebhookEventListItem,
} from '../lib/api';

const PAGE_SIZE = 50;
const DETAIL_FOCUSABLE =
  'button:not([disabled]), [tabindex]:not([tabindex="-1"])';

function todayLocalDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export default function StreamerBotEventsPage() {
  const { t, i18n } = useTranslation('streamerbotEvents');
  const [fromDate, setFromDate] = useState(todayLocalDate);
  const [toDate, setToDate] = useState(todayLocalDate);
  const [eventType, setEventType] = useState('');
  const [eventTypes, setEventTypes] = useState<string[]>([]);
  const [items, setItems] = useState<StreamerBotWebhookEventListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<StreamerBotWebhookEventDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailDialogRef = useRef<HTMLDivElement | null>(null);
  const detailCloseRef = useRef<HTMLButtonElement | null>(null);
  const detailReturnFocusRef = useRef<HTMLElement | null>(null);

  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.resolvedLanguage || i18n.language || 'en', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    [i18n.language, i18n.resolvedLanguage],
  );

  const formatReceivedAt = useCallback(
    (iso: string) => {
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return iso;
      return dateFormatter.format(date);
    },
    [dateFormatter],
  );

  const loadEventTypes = useCallback(async () => {
    const res = await api.getStreamerBotWebhookEventTypes();
    setEventTypes(res.eventTypes);
  }, []);

  const loadEvents = useCallback(
    async (nextOffset = 0) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.getStreamerBotWebhookEvents({
          eventType: eventType || undefined,
          from: fromDate || undefined,
          to: toDate || undefined,
          limit: PAGE_SIZE,
          offset: nextOffset,
        });
        setItems(res.items);
        setTotal(res.total);
        setOffset(res.offset);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [eventType, fromDate, toDate],
  );

  useEffect(() => {
    void loadEventTypes().catch(() => {
      /* types are optional for first load */
    });
  }, [loadEventTypes]);

  useEffect(() => {
    void loadEvents(0);
  }, [loadEvents]);

  const openDetail = useCallback(
    async (id: number, trigger: HTMLElement | null) => {
      detailReturnFocusRef.current = trigger;
      setSelectedId(id);
      setDetail(null);
      setDetailError(null);
      setDetailLoading(true);
      try {
        const res = await api.getStreamerBotWebhookEvent(id);
        setDetail(res);
      } catch (err) {
        setDetailError(err instanceof Error ? err.message : String(err));
      } finally {
        setDetailLoading(false);
      }
    },
    [],
  );

  const closeDetail = useCallback(() => {
    setSelectedId(null);
    setDetail(null);
    setDetailError(null);
    const target = detailReturnFocusRef.current;
    if (target) window.requestAnimationFrame(() => target.focus());
  }, []);

  useEffect(() => {
    if (selectedId == null) return;
    const frame = window.requestAnimationFrame(() => detailCloseRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeDetail();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = detailDialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(DETAIL_FOCUSABLE),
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
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [closeDetail, selectedId]);

  const pageStart = total === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(offset + items.length, total);
  const canPrev = offset > 0;
  const canNext = offset + PAGE_SIZE < total;
  const showTable = items.length > 0;
  const initialLoading = loading && !showTable;

  return (
    <div className="pb-10">
      <PageHeader title={t('title')} description={t('description')} />

      <div className={PAGE_CONTENT_CLASS}>
        <form
          className="mb-5 grid gap-3 rounded-xl border border-surface/60 bg-bg-soft/60 p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)_auto] lg:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            void loadEvents(0);
            void loadEventTypes().catch(() => undefined);
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-text-muted">{t('filters.from')}</span>
            <input
              type="date"
              value={fromDate}
              onChange={(event) => setFromDate(event.target.value)}
              className="h-10 rounded-lg border border-surface/70 bg-bg px-3 text-sm text-text outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/20 [color-scheme:dark]"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-text-muted">{t('filters.to')}</span>
            <input
              type="date"
              value={toDate}
              onChange={(event) => setToDate(event.target.value)}
              className="h-10 rounded-lg border border-surface/70 bg-bg px-3 text-sm text-text outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/20 [color-scheme:dark]"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-text-muted">{t('filters.type')}</span>
            <select
              value={eventType}
              onChange={(event) => setEventType(event.target.value)}
              className="form-select h-10 w-full rounded-lg border border-surface/70 bg-bg pl-3 pr-8 text-sm text-text outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/20 [color-scheme:dark]"
            >
              <option value="">{t('filters.allTypes')}</option>
              {eventTypes.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            className={buttonClassName({ variant: 'primary', className: 'w-full lg:w-auto' })}
          >
            {t('filters.apply')}
          </button>
        </form>

        {error ? (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200"
          >
            {error}
          </div>
        ) : null}

        {initialLoading ? (
          <EventsSkeleton label={t('results.loading')} />
        ) : !showTable ? (
          <EmptyState
            icon={<WebhookEventsIcon className="h-5 w-5" />}
            title={t('empty.title')}
            description={t('empty.description')}
          />
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-sm text-text-muted">
              <span aria-live="polite">
                {loading
                  ? t('results.loading')
                  : t('results.showing', {
                      start: String(pageStart),
                      end: String(pageEnd),
                      total: String(total),
                    })}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!canPrev || loading}
                  onClick={() => void loadEvents(Math.max(0, offset - PAGE_SIZE))}
                  className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                >
                  {t('results.previous')}
                </button>
                <button
                  type="button"
                  disabled={!canNext || loading}
                  onClick={() => void loadEvents(offset + PAGE_SIZE)}
                  className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                >
                  {t('results.next')}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-surface/60 bg-bg-soft/40">
              <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
                <thead className="border-b border-surface/60 bg-bg-soft/80 text-xs uppercase tracking-wide text-text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">{t('table.received')}</th>
                    <th className="px-4 py-2.5 font-medium">{t('table.type')}</th>
                    <th className="px-4 py-2.5 font-medium">{t('table.alert')}</th>
                    <th className="px-4 py-2.5 font-medium">{t('table.status')}</th>
                    <th className="px-4 py-2.5 text-right font-medium">
                      <span className="sr-only">{t('table.view')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr
                      key={item.id}
                      className="border-b border-surface/40 last:border-0 hover:bg-surface-soft/40"
                    >
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                        {formatReceivedAt(item.received_at)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">
                        {item.event_type ?? t('table.emptyValue')}
                      </td>
                      <td className="px-4 py-3 text-text-muted">
                        {item.alert_kind ?? t('table.emptyValue')}
                      </td>
                      <td className="px-4 py-3">
                        {item.error ? (
                          <span
                            className="inline-flex rounded-full border border-red-400/30 bg-red-500/10 px-2 py-0.5 text-xs font-medium text-red-300"
                            title={item.error}
                          >
                            {t('table.error')}
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-300">
                            {t('table.ok')}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          aria-label={t('table.viewLabel', { id: String(item.id) })}
                          onClick={(event) => void openDetail(item.id, event.currentTarget)}
                          className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                        >
                          {t('table.view')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {selectedId != null
        ? createPortal(
            <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
              <button
                type="button"
                aria-hidden="true"
                tabIndex={-1}
                onClick={closeDetail}
                className="absolute inset-0 cursor-default bg-black/70"
              />
              <div
                ref={detailDialogRef}
                role="dialog"
                aria-modal="true"
                aria-label={t('detail.dialogLabel')}
                className="relative flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-surface/70 bg-bg-soft shadow-2xl"
              >
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-surface/50 px-4 py-3">
                  <h2 className="text-sm font-semibold text-text">
                    {t('detail.title', { id: String(selectedId) })}
                    {detail?.event_type ? ` · ${detail.event_type}` : ''}
                  </h2>
                  <button
                    ref={detailCloseRef}
                    type="button"
                    onClick={closeDetail}
                    aria-label={t('detail.close')}
                    className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                  >
                    {t('detail.close')}
                  </button>
                </div>
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
                  {detailLoading ? (
                    <p className="text-sm text-text-muted">{t('detail.loading')}</p>
                  ) : null}
                  {detailError ? (
                    <div
                      role="alert"
                      className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200"
                    >
                      {detailError}
                    </div>
                  ) : null}
                  {detail ? (
                    <>
                      <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                        <div>
                          <dt className="text-xs font-medium text-text-muted">
                            {t('detail.received')}
                          </dt>
                          <dd className="mt-0.5">{formatReceivedAt(detail.received_at)}</dd>
                        </div>
                        <div>
                          <dt className="text-xs font-medium text-text-muted">
                            {t('detail.type')}
                          </dt>
                          <dd className="mt-0.5 font-mono text-xs">
                            {detail.event_type ?? t('table.emptyValue')}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs font-medium text-text-muted">
                            {t('detail.alert')}
                          </dt>
                          <dd className="mt-0.5">
                            {detail.alert_kind ?? t('table.emptyValue')}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs font-medium text-text-muted">
                            {t('detail.status')}
                          </dt>
                          <dd className="mt-0.5">
                            {detail.error ? (
                              <span className="text-red-300">{detail.error}</span>
                            ) : (
                              <span className="text-emerald-300">{t('table.ok')}</span>
                            )}
                          </dd>
                        </div>
                      </dl>
                      <div>
                        <h3 className="mb-2 text-sm font-medium">{t('detail.payload')}</h3>
                        <pre className="overflow-x-auto rounded-lg border border-surface/60 bg-bg p-3 text-xs leading-relaxed">
                          {formatJson(detail.payload)}
                        </pre>
                      </div>
                      {detail.alert != null ? (
                        <div>
                          <h3 className="mb-2 text-sm font-medium">
                            {t('detail.generatedAlert')}
                          </h3>
                          <pre className="overflow-x-auto rounded-lg border border-surface/60 bg-bg p-3 text-xs leading-relaxed">
                            {formatJson(detail.alert)}
                          </pre>
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function EventsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div
        className="overflow-hidden rounded-xl border border-surface/40 bg-bg-soft/40"
        aria-hidden="true"
      >
        {Array.from({ length: 6 }, (_, index) => (
          <div
            key={index}
            className="flex items-center gap-4 border-b border-surface/30 px-4 py-3.5 last:border-0"
          >
            <div className="h-3 w-32 animate-pulse rounded bg-surface/40" />
            <div className="h-3 w-40 animate-pulse rounded bg-surface/30" />
            <div className="h-3 w-24 animate-pulse rounded bg-surface/30" />
            <div className="ml-auto h-7 w-14 animate-pulse rounded-lg bg-surface/30" />
          </div>
        ))}
      </div>
    </div>
  );
}
