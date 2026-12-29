export const DEFAULT_CUE_SOUND_URL = '/sounds/cue-ding.wav';

export function cueVolumeToElement(volume?: number): number {
  if (!Number.isFinite(volume)) return 0.7;
  return Math.max(0, Math.min(1, (volume ?? 70) / 100));
}

/** Prime an audio element so browser/OBS sources can play on the first cue. */
export async function prepareCueAudio(audio: HTMLAudioElement): Promise<void> {
  const previousVolume = audio.volume;
  audio.volume = 0.001;
  try {
    await audio.play();
    audio.pause();
    audio.currentTime = 0;
  } catch {
    // Browsers may block until user interaction; cue playback retries later.
  } finally {
    audio.volume = previousVolume > 0 ? previousVolume : 0.7;
  }
}

/**
 * Play the cue sound. A fresh element is created per cue so rapid triggers can
 * overlap; the prepared fallback element is used if autoplay is restricted.
 */
export async function playCueSound(
  soundUrl: string,
  volume: number,
  fallbackAudio?: HTMLAudioElement | null,
): Promise<void> {
  const level = cueVolumeToElement(volume);
  if (level <= 0) return;

  const playback = new Audio(soundUrl);
  playback.preload = 'auto';
  playback.volume = level;

  const cleanup = () => {
    playback.removeEventListener('ended', cleanup);
    playback.removeEventListener('error', cleanup);
    playback.remove();
  };
  playback.addEventListener('ended', cleanup);
  playback.addEventListener('error', cleanup);
  document.body.appendChild(playback);

  try {
    await playback.play();
  } catch {
    cleanup();
    if (!fallbackAudio) return;
    fallbackAudio.pause();
    fallbackAudio.volume = level;
    fallbackAudio.currentTime = 0;
    try {
      await fallbackAudio.play();
    } catch {
      // Ignore autoplay restrictions; the OBS source normally allows audio.
    }
  }
}
