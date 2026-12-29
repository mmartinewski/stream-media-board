import { useCallback, useEffect, useRef, useState } from 'react';
import { useTopCenterToast } from '../components/TopCenterToast';
import { api, type CueSettingsResponse } from '../lib/api';
import { playCueSound } from '../lib/cueSound';

const MAX_CUE_SOUND_BYTES = 5 * 1024 * 1024;

export default function CueSoundPage() {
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
    try {
      await navigator.clipboard.writeText(obsUrl);
      showToast('URL copied to the clipboard.', 'success');
    } catch {
      showToast('Could not copy the URL to the clipboard.', 'error');
    }
  };

  const onSoundFileChange = async (file: File | null) => {
    if (!file) return;
    if (file.size > MAX_CUE_SOUND_BYTES) {
      showToast('Sound file is too large (max 5 MB).', 'error');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setUploading(true);
    try {
      const next = await api.uploadCueSound(file);
      setConfig(next);
      setVolume(next.volume);
      showToast(`Custom sound imported: ${next.custom_sound?.original_name ?? file.name}.`, 'success');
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
      showToast('Using the default ding again.', 'success');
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
          ? `Test ding sent to ${res.connected_cue_clients} OBS cue source(s).`
          : 'No OBS cue source is connected yet. Add the Browser Source in OBS using the URL above.',
        res.connected_cue_clients > 0 ? 'success' : 'error',
      );
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setTesting(false);
    }
  };

  if (loading) {
    return <p className="text-text-muted">Loading cue sound settings...</p>;
  }

  return (
    <section className="space-y-6">
      <header>
        <h2 className="text-xl font-semibold">Cue sound</h2>
        <p className="text-sm text-text-muted">
          Plays a notification sound when a video, image, or GIF is triggered. Audio clips do
          not trigger it. Use a separate Browser Source in OBS with monitoring only so the
          audience does not hear it.
        </p>
      </header>

      {toastPortal}

      <div className="rounded-md border border-surface bg-surface-soft p-4">
        <h3 className="text-sm font-medium">1. Browser Source no OBS</h3>
        <p className="mt-1 text-xs text-text-muted">
          No OBS: Sources → + → Browser. Use this URL (1×1 size is enough because the page is
          invisible):
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 break-all rounded-md border border-surface bg-bg px-2 py-1.5 text-sm text-text">
            {obsUrl}
          </code>
          <button
            type="button"
            onClick={() => void copyObsUrl()}
            className="shrink-0 rounded-md border border-surface bg-bg px-3 py-1.5 text-sm font-medium hover:border-accent"
          >
            Copy
          </button>
        </div>
        <div className="mt-3 space-y-1.5 rounded-md border border-sky-500/40 bg-sky-500/10 p-3 text-xs text-text-muted">
          <p>
            <span className="font-medium text-text">Para só quem está no PC ouvir:</span> no
            Browser Source, ative <span className="font-medium text-text">Control audio via OBS</span>.
            Depois abra <span className="font-medium text-text">Advanced Audio Properties</span> e
            deixe o source com{' '}
            <span className="font-medium text-text">Audio Monitoring = Monitor Only (mute output)</span>{' '}
            e sem nenhuma track de saída marcada.
          </p>
          <p>
            Em OBS → Settings → Audio → Advanced, escolha o dispositivo de monitoramento (seu
            fone). Assim o ding toca para você, mas não vai para a live nem para a gravação.
          </p>
          <p>
            A página é invisível e reconecta sozinha se o OBS recarregar o source.
          </p>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-text-muted">
          <span
            className={
              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium ' +
              ((connectedCue ?? 0) > 0
                ? 'bg-emerald-500/20 text-emerald-200'
                : 'bg-amber-500/15 text-amber-200')
            }
          >
            <span
              className={
                'h-1.5 w-1.5 rounded-full ' +
                ((connectedCue ?? 0) > 0 ? 'bg-emerald-300' : 'bg-amber-300')
              }
            />
            {connectedCue === null
              ? 'Checking OBS connection...'
              : `${connectedCue} OBS cue source${connectedCue === 1 ? '' : 's'} connected`}
          </span>
          <button
            type="button"
            disabled={testing}
            onClick={() => void testInObs()}
            className="rounded-md border border-surface bg-bg px-3 py-1.5 text-sm font-medium text-text hover:border-accent disabled:cursor-not-allowed disabled:opacity-40"
          >
            {testing ? 'Sending...' : 'Send test ding to OBS'}
          </button>
        </div>
      </div>

      <div className="rounded-md border border-surface bg-surface-soft p-4">
        <h3 className="text-sm font-medium">2. Som e volume</h3>
        <div className="mt-3 rounded-md border border-surface bg-bg/60 p-3">
          <p className="text-sm">
            Som atual:{' '}
            <span className="font-medium text-text">
              {config?.custom_sound
                ? `Custom — ${config.custom_sound.original_name}`
                : 'Default ding (built-in)'}
            </span>
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <input
              ref={fileInputRef}
              id="cue-sound-file"
              type="file"
              accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.opus,.webm"
              disabled={uploading}
              onChange={(e) => void onSoundFileChange(e.target.files?.[0] ?? null)}
              className="block min-w-[200px] flex-1 text-sm text-text-muted file:mr-3 file:rounded-md file:border-0 file:bg-accent file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-white disabled:opacity-50"
            />
            {config?.custom_sound ? (
              <button
                type="button"
                disabled={deleting || uploading}
                onClick={() => void removeCustomSound()}
                className="rounded-md border border-surface bg-bg px-3 py-1.5 text-sm font-medium hover:border-accent disabled:cursor-not-allowed disabled:opacity-40"
              >
                {deleting ? 'Removing...' : 'Use default ding'}
              </button>
            ) : null}
          </div>
          <p className="mt-1.5 text-xs text-text-muted">
            {uploading
              ? 'Importing sound...'
              : 'MP3, WAV, OGG, M4A, AAC, OPUS or WebM — up to 5 MB. The default ding is built into the app.'}
          </p>
        </div>

        <div className="mt-4">
          <label htmlFor="cue-volume" className="block text-sm font-medium">
            Cue volume: {volume}%
          </label>
          <div className="mt-1 flex items-center gap-3">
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
              aria-label="Cue volume number"
              className="w-20 rounded-md border border-surface bg-bg px-2 py-1 text-sm outline-none focus:border-accent"
            />
          </div>
          <p className="mt-1 text-xs text-text-muted">
            0 mutes the ding. The volume is applied live in the OBS cue page.
          </p>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!config}
            onClick={() => void testHere()}
            className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Test sound here
          </button>
          <span className="text-xs text-text-muted">
            Plays the sound in this browser tab only (useful to preview the sound/volume).
          </span>
        </div>
      </div>
    </section>
  );
}
