import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTopCenterToast } from '../components/TopCenterToast';
import { buttonClassName } from '../components/ui/buttonStyles';
import PageHeader from '../components/ui/PageHeader';
import { PAGE_CONTENT_CLASS } from '../components/ui/pageLayout';
import { api, type LanHelpStatus } from '../lib/api';
import { copyTextToClipboard } from '../lib/clipboard';

const CARD_CLASS = 'rounded-xl border border-surface/60 bg-bg-soft p-4 sm:p-5';
const SECTION_TITLE_CLASS = 'text-base font-semibold tracking-tight text-text';
const CODE_CLASS =
  'block overflow-x-auto rounded-lg border border-surface/60 bg-bg px-3 py-2 font-mono text-xs leading-5 text-text';

export default function LanHelpPage() {
  const { t, i18n } = useTranslation('lanHelp');
  const { showToast, toastPortal } = useTopCenterToast();
  const [status, setStatus] = useState<LanHelpStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setStatus(await api.getLanHelpStatus());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const copy = useCallback(
    (value: string) => {
      void copyTextToClipboard(value).then((copied) => {
        showToast(
          copied ? t('copied') : t('copyFailed'),
          copied ? 'success' : 'error',
        );
      });
    },
    [showToast, t],
  );

  const locale = i18n.resolvedLanguage || i18n.language;
  const formatDate = (value: string | null): string => {
    if (!value) return '—';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return value;
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(parsed);
  };

  const isHttps = window.location.protocol === 'https:';
  const primaryIp = status?.lan_ips[0] ?? window.location.hostname;
  const baseUrl = `https://${primaryIp}:8443`;

  const urlRows = useMemo(() => {
    if (!status) return [];
    const rows: Array<{ key: string; label: string; value: string }> = [
      { key: 'admin', label: t('urls.admin'), value: baseUrl },
      {
        key: 'stage',
        label: t('urls.obsStage'),
        value: `${baseUrl}/overlay/browser?mode=stage`,
      },
      {
        key: 'green',
        label: t('urls.obsGreen'),
        value: `${baseUrl}/overlay/browser?mode=stage&category=green-screen`,
      },
      {
        key: 'audio',
        label: t('urls.obsAudio'),
        value: `${baseUrl}/overlay/browser?mode=audio`,
      },
      { key: 'alerts', label: t('urls.obsAlerts'), value: `${baseUrl}/overlay/alerts` },
      { key: 'cue', label: t('urls.obsCue'), value: `${baseUrl}/overlay/cue` },
    ];
    for (const panel of status.content_panels) {
      rows.push({
        key: `panel-${panel.key}`,
        label: `${t('urls.contentPanels')} — ${panel.name}`,
        value: `${baseUrl}/overlay/panel/${encodeURIComponent(panel.key)}`,
      });
    }
    return rows;
  }, [baseUrl, status, t]);

  const troubleshootingItems = [
    { title: t('troubleshooting.gatewayTitle'), body: t('troubleshooting.gatewayBody') },
    { title: t('troubleshooting.forbiddenTitle'), body: t('troubleshooting.forbiddenBody') },
    { title: t('troubleshooting.certTitle'), body: t('troubleshooting.certBody') },
    { title: t('troubleshooting.noSourceTitle'), body: t('troubleshooting.noSourceBody') },
    { title: t('troubleshooting.portTitle'), body: t('troubleshooting.portBody') },
  ];

  return (
    <>
      {toastPortal}
      <div className="pb-10">
        <PageHeader
          title={t('title')}
          description={t('description')}
          actions={
            <button
              type="button"
              onClick={() => void reload()}
              disabled={loading}
              className={buttonClassName({ variant: 'secondary', size: 'sm' })}
            >
              {t('refresh')}
            </button>
          }
        />
        <div className={PAGE_CONTENT_CLASS}>
          {loading && !status ? (
            <div role="status" aria-live="polite" className="space-y-3">
              <span className="sr-only">{t('loading')}</span>
              <div aria-hidden="true" className="h-24 animate-pulse rounded-xl bg-bg-soft/60" />
              <div aria-hidden="true" className="h-48 animate-pulse rounded-xl bg-bg-soft/60" />
              <div aria-hidden="true" className="h-32 animate-pulse rounded-xl bg-bg-soft/60" />
            </div>
          ) : error ? (
            <div role="alert" className={CARD_CLASS}>
              <h2 className="text-base font-semibold text-text">{t('loadErrorTitle')}</h2>
              <p className="mt-1 text-sm text-red-300">{error}</p>
              <button
                type="button"
                onClick={() => void reload()}
                className={buttonClassName({ variant: 'primary', size: 'sm', className: 'mt-4' })}
              >
                {t('retry')}
              </button>
            </div>
          ) : status ? (
            <div className="space-y-4">
              <section className={CARD_CLASS}>
                <h2 className={SECTION_TITLE_CLASS}>{t('sections.status')}</h2>
                <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                      {t('status.connection')}
                    </dt>
                    <dd className="mt-1 text-text">
                      {isHttps ? t('status.https') : t('status.http')}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                      {t('status.lanIps')}
                    </dt>
                    <dd className="mt-1 break-all text-text">
                      {status.lan_ips.length > 0
                        ? status.lan_ips.join(', ')
                        : t('status.noLanIp')}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                      {t('status.allowedHosts')}
                    </dt>
                    <dd className="mt-1 break-all text-text">
                      {status.allowed_hosts.length > 0
                        ? status.allowed_hosts.join(', ')
                        : t('status.allowedHostsEmpty')}
                    </dd>
                  </div>
                </dl>
                {!isHttps ? (
                  <p className="mt-3 rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-sm text-amber-200">
                    {t('status.httpWarning')}
                  </p>
                ) : null}
              </section>

              <section className={CARD_CLASS}>
                <h2 className={SECTION_TITLE_CLASS}>{t('sections.urls')}</h2>
                <ul className="mt-3 space-y-2">
                  {urlRows.map((row) => (
                    <li
                      key={row.key}
                      className="flex flex-col gap-2 rounded-lg border border-surface/40 bg-bg/40 p-3 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-text-muted">{row.label}</div>
                        <code className="mt-1 block break-all text-xs text-text">{row.value}</code>
                      </div>
                      <button
                        type="button"
                        onClick={() => copy(row.value)}
                        aria-label={`${t('urls.copy')}: ${row.label}`}
                        className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                      >
                        {t('urls.copy')}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>

              <section className={CARD_CLASS}>
                <h2 className={SECTION_TITLE_CLASS}>{t('sections.certificate')}</h2>
                {status.ca.exists ? (
                  <div className="mt-3 space-y-3 text-sm">
                    <p className="text-emerald-300">{t('ca.available')}</p>
                    <dl className="grid gap-3">
                      <div>
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          {t('ca.subject')}
                        </dt>
                        <dd className="mt-1 break-all text-text">{status.ca.subject ?? '—'}</dd>
                      </div>
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="min-w-0 flex-1">
                          <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                            {t('ca.thumbprint')}
                          </dt>
                          <dd className="mt-1 break-all font-mono text-xs text-text">
                            {status.ca.thumbprint ?? '—'}
                          </dd>
                        </div>
                        {status.ca.thumbprint ? (
                          <button
                            type="button"
                            onClick={() => copy(status.ca.thumbprint ?? '')}
                            className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                          >
                            {t('ca.copyThumbprint')}
                          </button>
                        ) : null}
                      </div>
                      <div>
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          {t('ca.expires')}
                        </dt>
                        <dd className="mt-1 text-text">{formatDate(status.ca.not_after)}</dd>
                      </div>
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="min-w-0 flex-1">
                          <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                            {t('ca.path')}
                          </dt>
                          <dd className="mt-1 break-all font-mono text-xs text-text">
                            {status.ca.path}
                          </dd>
                        </div>
                        <button
                          type="button"
                          onClick={() => copy(status.ca.path)}
                          className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                        >
                          {t('ca.copyPath')}
                        </button>
                      </div>
                    </dl>
                    {status.ca.download_url ? (
                      <a
                        href={status.ca.download_url}
                        className={buttonClassName({ variant: 'primary', size: 'sm' })}
                      >
                        {t('ca.download')}
                      </a>
                    ) : null}
                  </div>
                ) : (
                  <div className="mt-3 text-sm">
                    <p className="text-amber-300">{t('ca.missing')}</p>
                    <p className="mt-1 text-text-muted">{t('ca.missingHint')}</p>
                    <code className={`${CODE_CLASS} mt-2`}>{status.ca.path}</code>
                  </div>
                )}
              </section>

              <section className={CARD_CLASS}>
                <h2 className={SECTION_TITLE_CLASS}>{t('sections.steps')}</h2>
                <div className="mt-3 grid gap-5 lg:grid-cols-2">
                  <div>
                    <h3 className="text-sm font-semibold text-text">{t('steps.serverTitle')}</h3>
                    <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-text-muted">
                      <li>{t('steps.server1')}</li>
                      <li>{t('steps.server2')}</li>
                      <li>{t('steps.server3')}</li>
                    </ol>
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-text">{t('steps.windowsTitle')}</h3>
                    <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-text-muted">
                      <li>{t('steps.windows1')}</li>
                      <li>
                        {t('steps.windows2')}
                        <code className={`${CODE_CLASS} mt-2`}>
                          certutil -addstore -f Root .\smb-caddy-root.crt
                        </code>
                      </li>
                      <li>{t('steps.windows3')}</li>
                    </ol>
                  </div>
                  <div className="lg:col-span-2">
                    <h3 className="text-sm font-semibold text-text">{t('steps.mobileTitle')}</h3>
                    <ul className="mt-2 list-disc space-y-2 pl-5 text-sm text-text-muted">
                      <li>{t('steps.android')}</li>
                      <li>{t('steps.ios')}</li>
                    </ul>
                  </div>
                </div>
              </section>

              <section className={CARD_CLASS}>
                <h2 className={SECTION_TITLE_CLASS}>{t('sections.troubleshooting')}</h2>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {troubleshootingItems.map((item) => (
                    <div
                      key={item.title}
                      className="rounded-lg border border-surface/40 bg-bg/40 p-3 text-sm"
                    >
                      <h3 className="font-semibold text-text">{item.title}</h3>
                      <p className="mt-1 text-text-muted">{item.body}</p>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
