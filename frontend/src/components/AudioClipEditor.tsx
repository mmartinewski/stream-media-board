import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { bindDocumentPointerDrag } from '../lib/documentPointerDrag';
import { isValidTimeString, secondsToTimeString, timeStringToSeconds } from '../lib/time';
import { effectiveVolumeToElement } from '../lib/volume';

const MIN_CLIP_SEC = 0.05;
const MAX_CLIP_SEC = 300;
const WAVEFORM_PEAKS = 1200;
const WAVEFORM_SAMPLE_RATE = 11025;
const WAVEFORM_CACHE_LIMIT = 12;

type DragHandle = 'start' | 'end' | 'playhead';

const waveformCache = new Map<string, number[]>();

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function parseTime(value: string, fallback: number): number {
  if (!isValidTimeString(value)) return fallback;
  try {
    return timeStringToSeconds(value);
  } catch {
    return fallback;
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

function readCachedPeaks(audioUrl: string): number[] | null {
  const cached = waveformCache.get(audioUrl);
  if (!cached) return null;
  // Refresh insertion order so the most recently used waveforms survive.
  waveformCache.delete(audioUrl);
  waveformCache.set(audioUrl, cached);
  return cached;
}

function cachePeaks(audioUrl: string, peaks: number[]): void {
  waveformCache.set(audioUrl, peaks);
  while (waveformCache.size > WAVEFORM_CACHE_LIMIT) {
    const oldest = waveformCache.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    waveformCache.delete(oldest);
  }
}

async function decodeWaveformPeaks(audioUrl: string): Promise<number[]> {
  const response = await fetch(audioUrl);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const arrayBuffer = await response.arrayBuffer();

  // Decode at a low sample rate: waveforms only need amplitude peaks, and this
  // is dramatically faster and lighter than decoding full 44.1/48 kHz audio.
  const OfflineCtor =
    typeof OfflineAudioContext !== 'undefined'
      ? OfflineAudioContext
      : (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
          .webkitOfflineAudioContext;

  let buffer: AudioBuffer;
  if (OfflineCtor) {
    const ctx = new OfflineCtor(1, WAVEFORM_SAMPLE_RATE, WAVEFORM_SAMPLE_RATE);
    buffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
  } else {
    const ctx = new AudioContext();
    try {
      buffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    } finally {
      void ctx.close().catch(() => undefined);
    }
  }

  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    channels.push(buffer.getChannelData(c));
  }
  const channelCount = Math.max(channels.length, 1);
  const length = buffer.length;
  const blockSize = Math.max(1, Math.floor(length / WAVEFORM_PEAKS));
  const nextPeaks: number[] = [];

  for (let i = 0; i < WAVEFORM_PEAKS; i += 1) {
    let max = 0;
    const start = i * blockSize;
    const end = Math.min(length, start + blockSize);
    for (let j = start; j < end; j += 1) {
      let sample = 0;
      for (let c = 0; c < channels.length; c += 1) {
        sample += channels[c]?.[j] ?? 0;
      }
      const value = Math.abs(sample / channelCount);
      if (value > max) max = value;
    }
    nextPeaks.push(max);
  }
  const peakMax = Math.max(...nextPeaks, 0.001);
  return nextPeaks.map((peak) => peak / peakMax);
}

/**
 * Instant audio preview/trimmer. Playback, seeking, looping and trim handles
 * run directly on the staged audio file in the browser; FFmpeg is only used
 * when the clip is saved.
 */
export default function AudioClipEditor({
  audioUrl,
  durationSeconds,
  startTime,
  endTime,
  onStartChange,
  onEndChange,
  previewVolume = 100,
}: {
  audioUrl: string;
  durationSeconds: number | null;
  startTime: string;
  endTime: string;
  onStartChange: (value: string) => void;
  onEndChange: (value: string) => void;
  /** Clip volume (0-300), applied live to the preview player. */
  previewVolume?: number;
}) {
  const fallbackDuration =
    durationSeconds != null && Number.isFinite(durationSeconds) && durationSeconds > 0
      ? durationSeconds
      : 0;
  const initialIn = Math.max(0, parseTime(startTime, 0));
  const initialOut = Math.max(initialIn, parseTime(endTime, fallbackDuration));

  const rootRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  const [duration, setDuration] = useState(fallbackDuration);
  const [inSec, setInSec] = useState(initialIn);
  const [outSec, setOutSec] = useState(initialOut);
  const [currentSec, setCurrentSec] = useState(initialIn);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [dragHandle, setDragHandle] = useState<DragHandle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [peaks, setPeaks] = useState<number[]>(() => readCachedPeaks(audioUrl) ?? []);
  const [loadingWaveform, setLoadingWaveform] = useState(
    () => !waveformCache.has(audioUrl),
  );
  const [waveError, setWaveError] = useState<string | null>(null);
  const [canvasWidth, setCanvasWidth] = useState(0);

  const durationRef = useRef(duration);
  const fallbackDurationRef = useRef(fallbackDuration);
  const inSecRef = useRef(inSec);
  const outSecRef = useRef(outSec);
  const readyRef = useRef(ready);
  const loopRef = useRef(loop);
  const dragRef = useRef<DragHandle | null>(null);
  const dragWasPlayingRef = useRef(false);
  const resumeAfterDragRef = useRef(false);
  const mountedRef = useRef(true);
  const docDragCleanupRef = useRef<(() => void) | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  durationRef.current = duration;
  fallbackDurationRef.current = fallbackDuration;
  inSecRef.current = inSec;
  outSecRef.current = outSec;
  readyRef.current = ready;
  loopRef.current = loop;

  const setPlayhead = useCallback((seconds: number) => {
    setCurrentSec(clamp(seconds, 0, Math.max(durationRef.current, seconds)));
  }, []);

  const seekAudioTo = useCallback(
    (seconds: number) => {
      const audio = audioRef.current;
      const dur = durationRef.current;
      const target = clamp(seconds, 0, dur > 0 ? dur : seconds);
      setPlayhead(target);
      if (!audio) return;
      try {
        if (Math.abs(audio.currentTime - target) > 0.001) {
          audio.currentTime = target;
        }
      } catch {
        /* metadata may not be ready yet */
      }
    },
    [setPlayhead],
  );

  const commitIn = useCallback(
    (value: number) => {
      inSecRef.current = value;
      setInSec(value);
      onStartChange(secondsToTimeString(value));
    },
    [onStartChange],
  );

  const commitOut = useCallback(
    (value: number) => {
      outSecRef.current = value;
      setOutSec(value);
      onEndChange(secondsToTimeString(value));
    },
    [onEndChange],
  );

  const clampStartSec = useCallback((value: number): number => {
    const end = outSecRef.current;
    const dur = durationRef.current;
    const maxStart = Math.max(0, end - MIN_CLIP_SEC);
    const minStart = Math.max(0, end - MAX_CLIP_SEC);
    return clamp(value, minStart, Math.min(maxStart, dur > 0 ? dur : maxStart));
  }, []);

  const clampEndSec = useCallback((value: number): number => {
    const start = inSecRef.current;
    const dur = durationRef.current;
    const minEnd = Math.min(dur, start + MIN_CLIP_SEC);
    const maxEnd = Math.min(dur, start + MAX_CLIP_SEC);
    return clamp(value, minEnd, maxEnd);
  }, []);

  const enforceBoundary = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const start = inSecRef.current;
    const end = outSecRef.current;
    if (end <= start) {
      audio.pause();
      seekAudioTo(start);
      return;
    }
    if (loopRef.current) {
      seekAudioTo(start);
      if (audio.paused) {
        void audio.play().catch(() => undefined);
      }
      return;
    }
    audio.pause();
    seekAudioTo(end);
  }, [seekAudioTo]);

  const enforceBoundaryRef = useRef(enforceBoundary);
  enforceBoundaryRef.current = enforceBoundary;

  const startPlayback = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !readyRef.current) return;
    setError(null);
    const start = inSecRef.current;
    const end = outSecRef.current;
    if (end <= start) {
      seekAudioTo(start);
      return;
    }
    const current = audio.currentTime;
    if (current < start - 0.01 || current >= end - 0.02) {
      seekAudioTo(start);
    }
    const playPromise = audio.play();
    if (playPromise) {
      void playPromise.catch((err: unknown) => {
        if (!mountedRef.current) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Could not start playback.');
      });
    }
  }, [seekAudioTo]);

  const startPlaybackRef = useRef(startPlayback);
  startPlaybackRef.current = startPlayback;

  const pausePlayback = useCallback(() => {
    audioRef.current?.pause();
  }, []);

  const togglePlayback = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !readyRef.current) return;
    if (audio.paused) startPlayback();
    else audio.pause();
  }, [startPlayback]);

  const seekToStart = useCallback(() => {
    if (!readyRef.current) return;
    seekAudioTo(inSecRef.current);
  }, [seekAudioTo]);

  const seekToEnd = useCallback(() => {
    if (!readyRef.current) return;
    seekAudioTo(outSecRef.current);
  }, [seekAudioTo]);

  const seekBySeconds = useCallback(
    (delta: number) => {
      if (!readyRef.current) return;
      const audio = audioRef.current;
      if (!audio) return;
      const start = inSecRef.current;
      const end = outSecRef.current;
      seekAudioTo(clamp(audio.currentTime + delta, start, end));
    },
    [seekAudioTo],
  );

  const applyDragAt = useCallback(
    (handle: DragHandle, seconds: number) => {
      if (handle === 'start') {
        const next = clampStartSec(seconds);
        commitIn(next);
        seekAudioTo(next);
        return;
      }
      if (handle === 'end') {
        const next = clampEndSec(seconds);
        commitOut(next);
        seekAudioTo(next);
        return;
      }
      seekAudioTo(clamp(seconds, inSecRef.current, outSecRef.current));
    },
    [clampEndSec, clampStartSec, commitIn, commitOut, seekAudioTo],
  );

  const applyDragAtRef = useRef(applyDragAt);
  applyDragAtRef.current = applyDragAt;

  const finishDrag = useCallback(() => {
    const track = trackRef.current;
    const pointerId = activePointerIdRef.current;
    if (track && pointerId !== null) {
      try {
        if (track.hasPointerCapture(pointerId)) track.releasePointerCapture(pointerId);
      } catch {
        /* capture may already be gone */
      }
    }
    activePointerIdRef.current = null;
    docDragCleanupRef.current?.();
    docDragCleanupRef.current = null;
    dragRef.current = null;
    setDragHandle(null);

    const audio = audioRef.current;
    const atEnd = Boolean(audio && audio.currentTime >= outSecRef.current - 0.02);
    if (
      resumeAfterDragRef.current &&
      dragWasPlayingRef.current &&
      audio &&
      readyRef.current &&
      (!atEnd || loopRef.current)
    ) {
      startPlaybackRef.current();
    }
    resumeAfterDragRef.current = false;
    dragWasPlayingRef.current = false;
  }, []);

  const finishDragRef = useRef(finishDrag);
  finishDragRef.current = finishDrag;

  const beginDrag = (
    e: React.PointerEvent<HTMLElement>,
    handle: DragHandle,
    initialSeconds: number,
  ) => {
    if (e.button !== 0 || durationRef.current <= 0) return;
    e.preventDefault();
    e.stopPropagation();
    rootRef.current?.focus({ preventScroll: true });

    docDragCleanupRef.current?.();
    docDragCleanupRef.current = bindDocumentPointerDrag({
      pointerId: e.pointerId,
      onMove: (clientX) => {
        const track = trackRef.current;
        const dur = durationRef.current;
        if (!track || dur <= 0) return;
        const rect = track.getBoundingClientRect();
        const seconds = clamp(((clientX - rect.left) / rect.width) * dur, 0, dur);
        applyDragAtRef.current(dragRef.current ?? handle, seconds);
      },
      onEnd: () => finishDragRef.current(),
    });

    activePointerIdRef.current = e.pointerId;
    dragRef.current = handle;
    setDragHandle(handle);
    const audio = audioRef.current;
    const wasPlaying = Boolean(audio && !audio.paused);
    dragWasPlayingRef.current = wasPlaying;
    resumeAfterDragRef.current = wasPlaying;
    if (audio && !audio.paused) audio.pause();

    try {
      trackRef.current?.setPointerCapture(e.pointerId);
    } catch {
      /* document listeners still keep the drag alive */
    }
    applyDragAtRef.current(handle, initialSeconds);
  };

  const onTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || durationRef.current <= 0) return;
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const dur = durationRef.current;
    const seconds = clamp((x / rect.width) * dur, 0, dur);

    const startX = (inSecRef.current / dur) * rect.width;
    const endX = (outSecRef.current / dur) * rect.width;
    const playX = (clamp(currentSec, 0, dur) / dur) * rect.width;

    if (Math.abs(x - startX) <= 12 && Math.abs(x - startX) <= Math.abs(x - endX)) {
      beginDrag(e, 'start', seconds);
      return;
    }
    if (Math.abs(x - endX) <= 12) {
      beginDrag(e, 'end', seconds);
      return;
    }
    if (Math.abs(x - playX) <= 10) {
      beginDrag(e, 'playhead', seconds);
      return;
    }
    if (x > startX && x < endX) {
      beginDrag(e, 'playhead', seconds);
      return;
    }
    if (x <= startX) beginDrag(e, 'start', seconds);
    else beginDrag(e, 'end', seconds);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isEditableTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key;
    if (key === ' ' || key === 'Spacebar' || key === 'k' || key === 'K') {
      e.preventDefault();
      if (!e.repeat) togglePlayback();
      return;
    }
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      e.preventDefault();
      const direction = key === 'ArrowLeft' ? -1 : 1;
      seekBySeconds(direction * (e.shiftKey ? 0.1 : 1));
      return;
    }
    if (key === 'Home') {
      e.preventDefault();
      seekToStart();
      return;
    }
    if (key === 'End') {
      e.preventDefault();
      seekToEnd();
      return;
    }
    if (key === 'l' || key === 'L') {
      e.preventDefault();
      setLoop((value) => !value);
    }
  };

  // Reset transient playback state when the staged source changes. The media
  // load itself is owned by the stable <audio src> element.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      docDragCleanupRef.current?.();
      docDragCleanupRef.current = null;
      audioRef.current?.pause();
    };
  }, []);

  useEffect(() => {
    setPlaying(false);
    setReady(false);
    setError(null);
    setLoop(true);
    docDragCleanupRef.current?.();
    docDragCleanupRef.current = null;
    dragRef.current = null;
    setDragHandle(null);
    setDuration(fallbackDurationRef.current);
    durationRef.current = fallbackDurationRef.current;
    const nextIn = Math.max(0, parseTime(startTime, 0));
    const nextOut = Math.max(nextIn, parseTime(endTime, fallbackDurationRef.current));
    inSecRef.current = nextIn;
    outSecRef.current = nextOut;
    setInSec(nextIn);
    setOutSec(nextOut);
    setCurrentSec(nextIn);
    // Source changes are the only time the player is allowed to load from scratch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioUrl]);

  // Decode the waveform once per audio URL, independent of canvas resizes.
  useEffect(() => {
    if (!audioUrl) return;
    const cached = readCachedPeaks(audioUrl);
    if (cached) {
      setPeaks(cached);
      setLoadingWaveform(false);
      setWaveError(null);
      return;
    }
    let cancelled = false;
    setLoadingWaveform(true);
    setWaveError(null);
    setPeaks([]);
    void (async () => {
      try {
        const next = await decodeWaveformPeaks(audioUrl);
        if (cancelled) return;
        cachePeaks(audioUrl, next);
        setPeaks(next);
      } catch {
        if (!cancelled) setWaveError('Could not draw the waveform for this audio.');
      } finally {
        if (!cancelled) setLoadingWaveform(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [audioUrl]);

  useLayoutEffect(() => {
    if (!audioUrl) {
      setCanvasWidth(0);
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const update = () => {
      const width = canvas.clientWidth;
      setCanvasWidth((current) => (current === width ? current : width));
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [audioUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cssWidth = Math.max(1, canvas.clientWidth);
    const cssHeight = Math.max(1, canvas.clientHeight);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    ctx.fillStyle = '#0b0f14';
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    if (peaks.length === 0 || duration <= 0) return;

    const mid = cssHeight / 2;
    const targetBars = Math.max(60, Math.floor(cssWidth / 3));
    const step = cssWidth / targetBars;
    const barWidth = Math.max(1, step - 1);
    const startX = (inSec / duration) * cssWidth;
    const endX = (outSec / duration) * cssWidth;

    for (let i = 0; i < targetBars; i += 1) {
      const peakStart = Math.floor((i / targetBars) * peaks.length);
      const peakEnd = Math.max(peakStart + 1, Math.floor(((i + 1) / targetBars) * peaks.length));
      let peak = 0;
      for (let k = peakStart; k < peakEnd && k < peaks.length; k += 1) {
        const value = peaks[k] ?? 0;
        if (value > peak) peak = value;
      }
      const x = i * step;
      const centerX = x + barWidth / 2;
      const h = Math.max(1, peak * (cssHeight - 18));
      const inSelection = centerX >= startX && centerX <= endX;
      ctx.fillStyle = inSelection ? '#38bdf8' : '#475569';
      ctx.fillRect(x, mid - h / 2, barWidth, h);
    }
  }, [peaks, canvasWidth, duration, inSec, outSec]);

  // Apply edits made outside the timeline (initial load, edit mode, restored form).
  useEffect(() => {
    if (dragRef.current) return;
    const parsedIn = parseTime(startTime, Number.NaN);
    const parsedOut = parseTime(endTime, Number.NaN);
    if (!Number.isFinite(parsedIn) || !Number.isFinite(parsedOut)) return;
    const dur = durationRef.current;
    const nextIn = dur > 0 ? clamp(parsedIn, 0, dur) : Math.max(0, parsedIn);
    const nextOut =
      dur > 0 ? clamp(parsedOut, nextIn, dur) : Math.max(nextIn, parsedOut);
    setInSec((current) => (Math.abs(current - nextIn) < 0.0005 ? current : nextIn));
    setOutSec((current) => (Math.abs(current - nextOut) < 0.0005 ? current : nextOut));
    inSecRef.current = nextIn;
    outSecRef.current = nextOut;
  }, [startTime, endTime, duration, dragHandle]);

  // Keep the playhead inside the selected range when a bound changes.
  useEffect(() => {
    if (dragRef.current) return;
    const audio = audioRef.current;
    if (!audio || !readyRef.current || !audio.paused || audio.seeking) return;
    const clamped = clamp(audio.currentTime, inSecRef.current, outSecRef.current);
    if (Math.abs(audio.currentTime - clamped) > 0.005) {
      seekAudioTo(clamped);
    }
  }, [inSec, outSec, ready, seekAudioTo]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = effectiveVolumeToElement(previewVolume, 100);
  }, [previewVolume, audioUrl, ready]);

  // Advance the playhead and enforce the selected range while playing.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const audio = audioRef.current;
      if (!audio) return;
      if (audio.paused) {
        setPlaying(false);
        return;
      }
      const start = inSecRef.current;
      const end = outSecRef.current;
      const now = audio.currentTime;
      if (end > start && now >= end - 0.005) {
        enforceBoundaryRef.current();
      } else {
        setPlayhead(now);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, audioUrl, setPlayhead]);

  if (!audioUrl) return null;

  const startPct = duration > 0 ? clamp((inSec / duration) * 100, 0, 100) : 0;
  const endPct = duration > 0 ? clamp((outSec / duration) * 100, 0, 100) : 0;
  const playheadPct = duration > 0 ? clamp((currentSec / duration) * 100, 0, 100) : 0;
  const atStart = currentSec <= inSec + 0.001;
  const atEnd = currentSec >= outSec - 0.001;

  const handleKnobStyle = (pct: number): CSSProperties => ({ left: `${pct}%` });

  return (
    <div
      ref={rootRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="sm:col-span-2 rounded-md border border-surface/70 bg-bg/40 p-3 outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
      aria-label="Audio clip editor"
    >
      <audio
        ref={audioRef}
        src={audioUrl}
        preload="auto"
        className="hidden"
        onLoadedMetadata={(e) => {
          const audio = e.currentTarget;
          const mediaDuration =
            fallbackDurationRef.current > 0
              ? fallbackDurationRef.current
              : Number.isFinite(audio.duration) && audio.duration > 0
                ? audio.duration
                : 0;
          durationRef.current = mediaDuration;
          setDuration(mediaDuration);
          setReady(true);
          setError(null);
          audio.volume = effectiveVolumeToElement(previewVolume, 100);
          const target = clamp(
            audio.currentTime,
            inSecRef.current,
            Math.max(inSecRef.current, outSecRef.current),
          );
          if (Math.abs(audio.currentTime - target) > 0.001) {
            audio.currentTime = target;
          }
          setPlayhead(target);
        }}
        onCanPlay={() => {
          setReady(true);
        }}
        onPlay={() => {
          setPlaying(true);
          setError(null);
        }}
        onPause={() => {
          setPlaying(false);
        }}
        onEnded={(e) => {
          const audio = e.currentTarget;
          if (loopRef.current && outSecRef.current > inSecRef.current) {
            seekAudioTo(inSecRef.current);
            if (audio.paused) {
              void audio.play().catch(() => undefined);
            }
            return;
          }
          setPlaying(false);
          seekAudioTo(outSecRef.current);
        }}
        onSeeked={(e) => {
          if (!dragRef.current && !playing) {
            setPlayhead(e.currentTarget.currentTime);
          }
        }}
        onError={() => {
          setReady(false);
          setPlaying(false);
          setError(
            'Could not load this audio in the editor. Check whether its codec is supported by the browser.',
          );
        }}
      />

      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium">Audio trim</h3>
          <span className="text-xs text-text-muted">
            Drag trim handles or the playhead (max. {MAX_CLIP_SEC / 60} min).
          </span>
        </div>
        {loadingWaveform ? (
          <span className="text-xs text-text-muted">Generating waveform...</span>
        ) : null}
      </div>

      <div className="relative mt-4 px-2 pb-2">
        <div
          ref={trackRef}
          className="relative h-32 touch-none select-none rounded-md border border-surface bg-bg"
          onPointerDown={onTrackPointerDown}
          onDragStart={(e) => e.preventDefault()}
        >
          <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-md">
            <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
            {duration > 0 ? (
              <>
                <div
                  className="absolute inset-y-0 left-0 bg-black/45"
                  style={{ width: `${startPct}%` }}
                />
                <div
                  className="absolute inset-y-0 right-0 bg-black/45"
                  style={{ width: `${Math.max(0, 100 - endPct)}%` }}
                />
                <div
                  className="absolute inset-y-0 border-y border-sky-400/60 bg-sky-400/5"
                  style={{
                    left: `${startPct}%`,
                    width: `${Math.max(0, endPct - startPct)}%`,
                  }}
                />
              </>
            ) : null}
          </div>

          {duration > 0 ? (
            <>
              <div
                role="slider"
                aria-label="Trim start"
                aria-valuemin={0}
                aria-valuemax={duration}
                aria-valuenow={inSec}
                title="Trim start"
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  const sec = xToSecondsFromEvent(e, trackRef.current, durationRef.current);
                  beginDrag(e, 'start', sec);
                }}
                className="group absolute inset-y-0 z-30 w-5 -translate-x-1/2 cursor-ew-resize touch-none"
                style={handleKnobStyle(startPct)}
              >
                <div className="pointer-events-none absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 rounded bg-sky-100" />
                <div className="pointer-events-none absolute top-1/2 left-1/2 h-6 w-3 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-sky-100/80 bg-sky-300 shadow" />
              </div>

              <div
                role="slider"
                aria-label="Trim end"
                aria-valuemin={0}
                aria-valuemax={duration}
                aria-valuenow={outSec}
                title="Trim end (exclusive)"
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  const sec = xToSecondsFromEvent(e, trackRef.current, durationRef.current);
                  beginDrag(e, 'end', sec);
                }}
                className="group absolute inset-y-0 z-30 w-5 -translate-x-1/2 cursor-ew-resize touch-none"
                style={handleKnobStyle(endPct)}
              >
                <div className="pointer-events-none absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 rounded bg-sky-100" />
                <div className="pointer-events-none absolute top-1/2 left-1/2 h-6 w-3 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-sky-100/80 bg-sky-300 shadow" />
              </div>

              <div
                className="pointer-events-none absolute inset-y-0 z-20 w-0.5 -translate-x-1/2 bg-amber-300 shadow-[0_0_8px_rgba(252,211,77,0.85)]"
                style={{ left: `${playheadPct}%` }}
              />
              <div
                role="slider"
                aria-label="Playhead position"
                aria-valuemin={inSec}
                aria-valuemax={outSec}
                aria-valuenow={currentSec}
                title="Playhead"
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  const sec = xToSecondsFromEvent(e, trackRef.current, durationRef.current);
                  beginDrag(e, 'playhead', sec);
                }}
                className={
                  'absolute bottom-0 z-40 h-5 w-5 -translate-x-1/2 translate-y-1/2 touch-none rounded-full border-2 border-amber-200 bg-amber-300 shadow-md ' +
                  (dragHandle === 'playhead'
                    ? 'cursor-grabbing'
                    : 'cursor-grab')
                }
                style={handleKnobStyle(playheadPct)}
              />
            </>
          ) : null}

          {!ready && !error ? (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-md bg-black/50 text-xs text-white/80">
              Loading audio...
            </div>
          ) : null}
          {error ? (
            <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-2 rounded-md bg-black/85 p-4 text-center text-sm text-red-200">
              <p>{error}</p>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setError(null);
                  setReady(false);
                  audioRef.current?.load();
                }}
                className="rounded-md border border-white/30 px-3 py-1.5 text-white hover:border-white"
              >
                Retry
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {waveError ? <p className="mt-2 text-xs text-red-300">{waveError}</p> : null}

      <div className="mt-3 flex flex-wrap items-center gap-1.5" role="toolbar" aria-label="Playback controls">
        <button
          type="button"
          onClick={seekToStart}
          disabled={!ready || atStart}
          title="Go to selection start (Home)"
          aria-label="Go to selection start"
          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-surface bg-bg text-text hover:border-accent disabled:cursor-not-allowed disabled:opacity-35"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
            <path d="M6 5h2v14H6zM19 5v14l-9-7z" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => seekBySeconds(-1)}
          disabled={!ready || atStart}
          title="Back 1 second (Left)"
          aria-label="Back 1 second"
          className="inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-md border border-surface bg-bg px-2 text-xs font-medium text-text hover:border-accent disabled:cursor-not-allowed disabled:opacity-35"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
            <path d="M15 5v14l-8-7z" />
          </svg>
          <span className="hidden sm:inline">1s</span>
        </button>
        <button
          type="button"
          onClick={togglePlayback}
          disabled={!ready || outSec <= inSec}
          title="Play/Pause (Space)"
          aria-label={playing ? 'Pause' : 'Play selection'}
          className="inline-flex h-9 min-w-20 items-center justify-center gap-2 rounded-md bg-accent px-3 text-sm font-medium text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35"
        >
          {playing ? (
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
              <path d="M7 5h4v14H7zM13 5h4v14h-4z" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
              <path d="M8 5v14l11-7z" />
            </svg>
          )}
          {playing ? 'Pause' : 'Play'}
        </button>
        <button
          type="button"
          onClick={() => seekBySeconds(1)}
          disabled={!ready || atEnd}
          title="Forward 1 second (Right)"
          aria-label="Forward 1 second"
          className="inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-md border border-surface bg-bg px-2 text-xs font-medium text-text hover:border-accent disabled:cursor-not-allowed disabled:opacity-35"
        >
          <span className="hidden sm:inline">1s</span>
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
            <path d="M9 5v14l8-7z" />
          </svg>
        </button>
        <button
          type="button"
          onClick={seekToEnd}
          disabled={!ready || atEnd}
          title="Go to selection end (End)"
          aria-label="Go to selection end"
          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-surface bg-bg text-text hover:border-accent disabled:cursor-not-allowed disabled:opacity-35"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
            <path d="M16 5h2v14h-2zM5 5v14l9-7z" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => setLoop((value) => !value)}
          aria-pressed={loop}
          title="Loop selection (L)"
          className={
            'ml-auto inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-35 ' +
            (loop
              ? 'border-accent bg-accent/20 text-white'
              : 'border-surface bg-bg text-text hover:border-accent')
          }
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M17 2l4 4-4 4" />
            <path d="M3 11V9a3 3 0 013-3h15" />
            <path d="M7 22l-4-4 4-4" />
            <path d="M21 13v2a3 3 0 01-3 3H3" />
          </svg>
          Loop
        </button>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-text-muted tabular-nums">
        <p>
          Start <span className="font-mono text-text">{secondsToTimeString(inSec)}</span> - End{' '}
          <span className="font-mono text-text">{secondsToTimeString(outSec)}</span> - Playhead{' '}
          <span className="font-mono text-text">{secondsToTimeString(currentSec)}</span>
        </p>
        {duration > 0 ? (
          <p>
            Total <span className="font-mono text-text">{secondsToTimeString(duration)}</span>
          </p>
        ) : null}
      </div>
      <p className="mt-1 text-[11px] text-text-muted">
        Click the editor, then use Space to play/pause, Left/Right for 1 s (Shift for 0.1 s),
        Home/End for selection bounds, and L for loop. Click or drag inside the selection to move
        the playhead; drag the end handles to trim. Preview plays the loaded audio instantly and
        never re-encodes it.
      </p>
    </div>
  );
}

function xToSecondsFromEvent(
  e: React.PointerEvent<HTMLElement>,
  track: HTMLDivElement | null,
  duration: number,
): number {
  if (!track || duration <= 0) return 0;
  const rect = track.getBoundingClientRect();
  return clamp(((e.clientX - rect.left) / rect.width) * duration, 0, duration);
}
