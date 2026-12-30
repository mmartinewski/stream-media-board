import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTopCenterToast } from '../components/TopCenterToast';
import PageHeader from '../components/ui/PageHeader';
import { buttonClassName } from '../components/ui/buttonStyles';
import { PAGE_CONTENT_CLASS } from '../components/ui/pageLayout';
import { api, type CueSettingsResponse } from '../lib/api';
import { copyTextToClipboard } from '../lib/clipboard';
import { playCueSound } from '../lib/cueSound';

const MAX_CUE_SOUND_BYTES = 5 * 1024 * 1024;

export default function CueSoundPage() {
  const { t } = useTranslation('cueSound');
  const { showToast, toastPortal } = useTopCenterToast();
  const [config, setConfig] = useState<CueSettingsResponse | null>(null);
  const [volume, setVolume] = useState(70);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [testing, setTesting] = useState(false);
  const [connectedCue, setConnectedCue] = useState<number | null>(null);
  const loadedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const status = await api.getBrowserSourceStatus();
      setConnectedCue(status.clients_by_mode?.cue ?? 0);
    } catch {
      /* status is informative only */
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const next = await api.getCueSettings();
        if (cancelled) return;
        setConfig(next);
        setVolume(next.volume);
        loadedRef.current = true;
      } catch (e) {
        if (!cancelled) showToast(e instanceof Error ? e.message : String(e), 'error');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showToast]);

  useEffect(() => {
    void refreshStatus();
    const timer = window.setInterval(() => void refreshStatus(), 4000);
    return () => window.clearInterval(timer);
  }, [refreshStatus]);

  // Save the volume shortly after the slider/number settles.
  useEffect(() => {
    if (!loadedRef.current || !config || volume === config.volume) return;
    const timer = window.setTimeout(() => {
      void api
        .updateCueSettings({ volume })
        .then((next) => {
          setConfig(next);
        })
        .catch((e) => showToast(e instanceof Error ? e.message : String(e), 'error'));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [volume, config, showToast]);

  const obsUrl = `${window.location.origin}/overlay/cue`;

  const copyObsUrl = async () => {
    const copied = await copyTextToClipboard(obsUrl);
    showToast(t(copied ? 'obs.copied' : 'obs.copyError'), copied ? 'success' : 'error');
  };

  const onSoundFileChange = async (file: File | null) => {
    if (!file) return;
    if (file.size > MAX_CUE_SOUND_BYTES) {
      showToast(t('sound.tooLarge'), 'error');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setUploading(true);
    try {
      const next = await api.uploadCueSound(file);
      setConfig(next);
      setVolume(next.volume);
      showToast(
        t('sound.imported', { name: next.custom_sound?.original_name ?? file.name }),
        'success',
      );
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const removeCustomSound = async () => {
    setDeleting(true);
    try {
      const next = await api.deleteCueSound();
      setConfig(next);
      setVolume(next.volume);
      showToast(t('sound.usingDefault'), 'success');
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const testHere = async () => {
    if (!config) return;
    await playCueSound(config.active_sound_url, volume);
  };

  const testInObs = async () => {
    setTesting(true);
    try {
      const res = await api.testCueSound();
      setConnectedCue(res.connected_cue_clients);
      showToast(
        res.connected_cue_clients > 0
          ? t('obs.testSent', { count: res.connected_cue_clients })
          : t('obs.testNoSource'),
        res.connected_cue_clients > 0 ? 'success' : 'error',
      );
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setTesting(false);
    }
  };

  const connected = (connectedCue ?? 0) > 0;

  return (
    <>
      {toastPortal}
      <div className="pb-10">
        <PageHeader title={t('title')} description={t('description')} />

        <div className={PAGE_CONTENT_CLASS + ' space-y-4'}>
          {loading ? (
            <CueSkeleton label={t('loading')} />
          ) : (
            <>
              <section className="rounded-xl border border-surface/60 bg-bg-soft/60 p-4 sm:p-5">
                <h2 className="text-base font-semibold tracking-tight text-text">
                  {t('obs.title')}
                </h2>
                <p className="mt-1 max-w-3xl text-sm leading-6 text-text-muted">
                  {t('obs.description')}
                </p>

                <div className="mt-4">
                  <p className="text-xs font-medium text-text-muted">{t('obs.urlLabel')}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <code className="min-w-0 flex-1 break-all rounded-lg border border-surface/60 bg-bg px-3 py-2 text-sm text-text">
                      {obsUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyObsUrl()}
                      className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                    >
                      {t('obs.copy')}
                    </button>
                  </div>
                </div>

                <div className="mt-4 space-y-2 rounded-lg border border-sky-500/30 bg-sky-500/[0.06] p-3.5 text-xs leading-5 text-text-muted">
                  <p>
                    <span className="font-medium text-sky-100">{t('obs.monitoringTitle')}</span>{' '}
                    {t('obs.monitoringControlAudio')}
                  </p>
                  <p>{t('obs.monitoringProperties')}</p>
                  <p>{t('obs.monitoringDevice')}</p>
                  <p>{t('obs.monitoringReconnect')}</p>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  <span
                    className={
                      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ' +
                      (connected
                        ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-amber-400/30 bg-amber-500/10 text-amber-200')
                    }
                  >
                    <span
                      aria-hidden="true"
                      className={
                        'h-1.5 w-1.5 rounded-full ' +
                        (connected
                          ? 'bg-emerald-400'
                          : connectedCue == null
                            ? 'animate-pulse bg-amber-300'
                            : 'bg-amber-400')
                      }
                    />
                    {connectedCue == null
                      ? t('obs.statusChecking')
                      : connected
                        ? t('obs.statusConnected', { count: connectedCue })
                        : t('obs.statusDisconnected')}
                  </span>
                  <button
                    type="button"
                    disabled={testing}
                    onClick={() => void testInObs()}
                    className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                  >
                    {testing ? t('obs.testing') : t('obs.testObs')}
                  </button>
                </div>
              </section>

              <section className="rounded-xl border border-surface/60 bg-bg-soft/60 p-4 sm:p-5">
                <h2 className="text-base font-semibold tracking-tight text-text">
                  {t('sound.title')}
                </h2>

                <div className="mt-4 rounded-lg border border-surface/60 bg-bg/60 p-3.5">
                  <p className="text-sm">
                    <span className="text-text-muted">{t('sound.current')}:</span>{' '}
                    <span className="font-medium text-text">
                      {config?.custom_sound
                        ? t('sound.custom', { name: config.custom_sound.original_name })
                        : t('sound.defaultName')}
                    </span>
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-2.5">
                    <label htmlFor="cue-sound-file" className="sr-only">
                      {t('sound.fileLabel')}
                    </label>
                    <input
                      ref={fileInputRef}
                      id="cue-sound-file"
                      type="file"
                      accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.opus,.webm"
                      disabled={uploading}
                      onChange={(e) => void onSoundFileChange(e.target.files?.[0] ?? null)}
                      className="block min-w-[200px] flex-1 text-sm text-text-muted file:mr-3 file:rounded-md file:border-0 file:bg-accent-strong file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-white disabled:opacity-50"
                    />
                    {config?.custom_sound ? (
                      <button
                        type="button"
                        disabled={deleting || uploading}
                        onClick={() => void removeCustomSound()}
                        className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                      >
                        {deleting ? t('sound.removing') : t('sound.useDefault')}
                      </button>
                    ) : null}
                  </div>
                  <p className="mt-2 text-xs leading-5 text-text-muted">
                    {uploading ? t('sound.importing') : t('sound.hint')}
                  </p>
                </div>

                <div className="mt-5">
                  <label htmlFor="cue-volume" className="block text-sm font-medium">
                    {t('sound.volumeLabel', { volume: String(volume) })}
                  </label>
                  <div className="mt-2 flex items-center gap-3">
                    <input
                      id="cue-volume"
                      type="range"
                      min={0}
                      max={100}
                      value={volume}
                      onChange={(e) => setVolume(Number(e.target.value))}
                      className="w-full accent-accent"
                    />
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={volume}
                      onChange={(e) => {
                        const next = Number(e.target.value);
                        if (!Number.isFinite(next)) return;
                        setVolume(Math.max(0, Math.min(100, Math.round(next))));
                      }}
                      aria-label={t('sound.volumeNumberLabel')}
                      className="h-9 w-20 rounded-lg border border-surface/70 bg-bg px-2.5 text-sm text-text outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/20"
                    />
                  </div>
                  <p className="mt-2 text-xs leading-5 text-text-muted">{t('sound.volumeHint')}</p>
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-surface/40 pt-4">
                  <button
                    type="button"
                    disabled={!config}
                    onClick={() => void testHere()}
                    className={buttonClassName({ variant: 'primary', size: 'sm' })}
                  >
                    {t('sound.testHere')}
                  </button>
                  <span className="text-xs leading-5 text-text-muted">{t('sound.testHint')}</span>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </>
  );
}

function CueSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div className="space-y-4" aria-hidden="true">
        {[0, 1].map((item) => (
          <div key={item} className="rounded-xl border border-surface/40 bg-bg-soft/40 p-5">
            <div className="h-4 w-44 animate-pulse rounded bg-surface/40" />
            <div className="mt-3 h-3 w-3/4 animate-pulse rounded bg-surface/30" />
            <div className="mt-4 h-10 w-full animate-pulse rounded-lg bg-surface/25" />
            <div className="mt-3 h-16 w-full animate-pulse rounded-lg bg-surface/20" />
          </div>
        ))}
      </div>
    </div>
  );
}
