import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import {
  DEFAULT_CUE_SOUND_URL,
  playCueSound,
  prepareCueAudio,
} from '../lib/cueSound';
import { getBrowserSourceEventsUrl } from '../lib/overlay';

interface CueEvent {
  type: 'cue';
  mediaKind?: 'audio' | 'video' | 'image';
  mediaUrl?: string;
  test?: boolean;
}

interface CueConfigEvent {
  type: 'cue_config';
  volume: number;
  soundUrl: string;
  customSoundName?: string | null;
}

type CueSseEvent = CueEvent | CueConfigEvent;

/**
 * Invisible OBS Browser Source page that only listens for cue events and plays
 * the configured notification sound. Media overlays/stages are untouched.
 */
export default function CueOverlayPage() {
  const [config, setConfig] = useState<{ soundUrl: string; volume: number }>({
    soundUrl: DEFAULT_CUE_SOUND_URL,
    volume: 70,
  });
  const configRef = useRef(config);
  configRef.current = config;
  const primeAudioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    document.documentElement.classList.add('browser-source-root');
    document.body.classList.add('browser-source-root');
    const unlockAudio = () => {
      const el = primeAudioRef.current;
      if (el) void prepareCueAudio(el);
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
    window.addEventListener('pointerdown', unlockAudio);
    window.addEventListener('keydown', unlockAudio);
    return () => {
      document.documentElement.classList.remove('browser-source-root');
      document.body.classList.remove('browser-source-root');
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadConfig = async () => {
      try {
        const next = await api.getCueSettings();
        if (cancelled) return;
        setConfig({ soundUrl: next.active_sound_url, volume: next.volume });
      } catch {
        /* keep the last known config */
      }
    };
    void loadConfig();

    const source = new EventSource(getBrowserSourceEventsUrl('cue'));
    source.onopen = () => {
      void loadConfig();
    };
    source.onmessage = (message) => {
      let event: CueSseEvent;
      try {
        event = JSON.parse(message.data) as CueSseEvent;
      } catch {
        return;
      }
      if (event.type === 'cue_config') {
        setConfig({
          soundUrl: event.soundUrl || DEFAULT_CUE_SOUND_URL,
          volume: Number.isFinite(event.volume) ? event.volume : 70,
        });
        return;
      }
      if (event.type === 'cue') {
        const current = configRef.current;
        void playCueSound(current.soundUrl, current.volume, primeAudioRef.current);
      }
    };

    return () => {
      cancelled = true;
      source.close();
    };
  }, []);

  useEffect(() => {
    const el = primeAudioRef.current;
    if (el) void prepareCueAudio(el);
  }, [config.soundUrl]);

  return (
    <div className="browser-source-stage" aria-hidden="true">
      <audio
        ref={primeAudioRef}
        className="browser-source-audio"
        src={config.soundUrl}
        preload="auto"
      />
    </div>
  );
}
