import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { bindDocumentPointerDrag } from '../lib/documentPointerDrag';
import { isValidTimeString, secondsToTimeString, timeStringToSeconds } from '../lib/time';
import { effectiveVolumeToElement } from '../lib/volume';
import { captureVideoFrameFile } from '../lib/videoFrameCapture';
import {
  FULL_VIDEO_CROP,
  cloneVideoCrop,
  computeContainedFrameRect,
  computeCroppedVideoStyles,
  dragVideoCrop,
  effectiveVideoDimensions,
  normalizeVideoCrop,
  type CropDragHandle,
  type VideoCropRect,
} from '../lib/videoCrop';

export type VideoClipEditorHandle = {
  captureCurrentFrame: () => Promise<File>;
};

const MIN_CLIP_SEC = 0.05;
const MAX_CLIP_SEC = 300;
const DEFAULT_FPS = 30;
const MIN_FPS = 1;
const MAX_FPS = 240;

type DragHandle = 'start' | 'end' | 'playhead';

type VideoFrameCallbackVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (
    callback: (now: number, metadata: { mediaTime: number }) => void,
  ) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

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

function normalizeFps(value: number | null | undefined): number {
  if (value == null || !Number.isFinite(value) || value < MIN_FPS || value > MAX_FPS) {
    return DEFAULT_FPS;
  }
  return value;
}

function normalizeFrameCount(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value) || value < 1) return null;
  return Math.round(value);
}

function frameRangeFor(
  inSec: number,
  outSec: number,
  duration: number,
  fps: number,
  frameCount?: number | null,
): { startIndex: number; endIndex: number; totalLastIndex: number } {
  if (!Number.isFinite(duration) || duration <= 0) {
    return { startIndex: 0, endIndex: 0, totalLastIndex: 0 };
  }
  const totalLastIndex =
    frameCount != null && Number.isFinite(frameCount) && frameCount >= 1
      ? Math.round(frameCount) - 1
      : Math.max(0, Math.ceil(duration * fps - 0.002) - 1);
  const safeIn = clamp(inSec, 0, duration);
  const safeOut = clamp(outSec, safeIn, duration);
  const startIndex = clamp(Math.ceil(safeIn * fps - 0.002), 0, totalLastIndex);
  const endIndex = clamp(
    Math.ceil(safeOut * fps - 0.002) - 1,
    startIndex,
    totalLastIndex,
  );
  return { startIndex, endIndex, totalLastIndex };
}

/** Frame containing the instant `seconds` (currentTime can be mid-frame). */
function frameIndexAtTime(seconds: number, fps: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.max(0, Math.floor(seconds * fps + 0.002));
}

/**
 * Seek a quarter frame past the start so the decoder presents that frame even
 * when the muxed timestamp is a fraction of a millisecond later than index/fps.
 */
function seekTimeForFrame(index: number, fps: number): number {
  return (index + 0.25) / fps;
}

/** Frame timestamp reported by rVFC can sit a fraction of a ms below index/fps. */
function frameIndexAtFrameTimestamp(seconds: number, fps: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.max(0, Math.floor(seconds * fps + 0.05));
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

function waitForEvent(target: EventTarget, eventName: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      target.removeEventListener(eventName, onEvent);
    };
    const onEvent = () => {
      cleanup();
      resolve();
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('The video did not finish seeking in time.'));
    }, timeoutMs);
    target.addEventListener(eventName, onEvent);
  });
}

const VideoClipEditor = forwardRef<
  VideoClipEditorHandle,
  {
    videoUrl: string;
    durationSeconds: number | null;
    frameRate?: number | null;
    frameCount?: number | null;
    startTime: string;
    endTime: string;
    onStartChange: (value: string) => void;
    onEndChange: (value: string) => void;
    /** Committed display-area crop; null/undefined means full frame. */
    videoCrop?: VideoCropRect | null;
    onVideoCropChange?: (crop: VideoCropRect | null) => void;
    /** Clip volume (0-100), applied live to the player. */
    previewVolume?: number;
    /** Mirrors the preview display only; the source video is untouched. */
    mirror?: boolean;
  }
>(function VideoClipEditor(
  {
    videoUrl,
    durationSeconds,
    frameRate,
    frameCount,
    startTime,
    endTime,
    onStartChange,
    onEndChange,
    videoCrop = null,
    onVideoCropChange,
    previewVolume = 100,
    mirror = false,
  },
  ref,
) {
  const fps = normalizeFps(frameRate);
  const declaredFrameCount = normalizeFrameCount(frameCount);
  const fallbackDuration =
    durationSeconds != null && Number.isFinite(durationSeconds) && durationSeconds > 0
      ? durationSeconds
      : 0;

  const initialIn = Math.max(0, parseTime(startTime, 0));
  const initialOut = Math.max(initialIn, parseTime(endTime, fallbackDuration));
  const initialRange = frameRangeFor(
    initialIn,
    initialOut,
    fallbackDuration,
    fps,
    declaredFrameCount,
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const [duration, setDuration] = useState(fallbackDuration);
  const [inSec, setInSec] = useState(initialIn);
  const [outSec, setOutSec] = useState(initialOut);
  const [playheadFrame, setPlayheadFrame] = useState(initialRange.startIndex);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  const [dragHandle, setDragHandle] = useState<DragHandle | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [cropMode, setCropMode] = useState(false);
  const [draftCrop, setDraftCrop] = useState<VideoCropRect>(() =>
    videoCrop ? cloneVideoCrop(videoCrop) : { ...FULL_VIDEO_CROP },
  );
  const [cropDragHandle, setCropDragHandle] = useState<CropDragHandle | null>(null);

  const durationRef = useRef(duration);
  const fallbackDurationRef = useRef(fallbackDuration);
  const frameCountRef = useRef(declaredFrameCount);
  const fpsRef = useRef(fps);
  const inSecRef = useRef(inSec);
  const outSecRef = useRef(outSec);
  const playheadFrameRef = useRef(playheadFrame);
  const readyRef = useRef(ready);
  const loopRef = useRef(loop);
  const dragRef = useRef<DragHandle | null>(null);
  const dragWasPlayingRef = useRef(false);
  const resumeAfterDragRef = useRef(false);
  const mountedRef = useRef(true);
  const presentedTimeRef = useRef<number | null>(null);
  const stepDrainRef = useRef(false);
  const stepTargetRef = useRef<number | null>(null);
  const stepPromiseRef = useRef<Promise<void> | null>(null);
  const docDragCleanupRef = useRef<(() => void) | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const cropDragCleanupRef = useRef<(() => void) | null>(null);
  const cropDragRef = useRef<{
    handle: CropDragHandle;
    startX: number;
    startY: number;
    startCrop: VideoCropRect;
  } | null>(null);

  const committedCrop = useMemo(() => normalizeVideoCrop(videoCrop), [videoCrop]);
  const naturalWidth = naturalSize?.width ?? 0;
  const naturalHeight = naturalSize?.height ?? 0;

  durationRef.current = duration;
  fallbackDurationRef.current = fallbackDuration;
  frameCountRef.current = declaredFrameCount;
  fpsRef.current = fps;
  inSecRef.current = inSec;
  outSecRef.current = outSec;
  playheadFrameRef.current = playheadFrame;
  readyRef.current = ready;
  loopRef.current = loop;

  const range = useMemo(
    () => frameRangeFor(inSec, outSec, duration, fps, declaredFrameCount),
    [inSec, outSec, duration, fps, declaredFrameCount],
  );
  const rangeRef = useRef(range);
  rangeRef.current = range;

  const displayFrameIndex = clamp(playheadFrame, range.startIndex, range.endIndex);
  const frameDuration = 1 / fps;

  const setPlaybackFrame = useCallback((index: number) => {
    playheadFrameRef.current = index;
    setPlayheadFrame(index);
  }, []);

  const seekVideoTo = useCallback((seconds: number, timeoutMs = 1500): Promise<void> => {
    const video = videoRef.current;
    if (!video || !readyRef.current || !Number.isFinite(seconds)) return Promise.resolve();
    const target = Math.max(0, seconds);
    const alreadyThere = Math.abs(video.currentTime - target) < 0.0005;
    if (alreadyThere && !video.seeking) {
      return Promise.resolve();
    }
    const seeked = waitForEvent(video, 'seeked', timeoutMs).catch(() => undefined);
    if (!alreadyThere) video.currentTime = target;
    return seeked;
  }, []);

  const seekToFrame = useCallback(
    (index: number) => {
      const safeIndex = Math.max(0, index);
      setPlaybackFrame(safeIndex);
      void seekVideoTo(seekTimeForFrame(safeIndex, fpsRef.current));
    },
    [seekVideoTo, setPlaybackFrame],
  );

  const commitIn = useCallback((value: number) => {
    inSecRef.current = value;
    setInSec(value);
    onStartChange(secondsToTimeString(value));
  }, [onStartChange]);

  const commitOut = useCallback((value: number) => {
    outSecRef.current = value;
    setOutSec(value);
    onEndChange(secondsToTimeString(value));
  }, [onEndChange]);

  const clampStartSec = useCallback((value: number): number => {
    const end = outSecRef.current;
    const dur = durationRef.current;
    const maxStart = Math.max(0, end - MIN_CLIP_SEC);
    const minStart = Math.max(0, end - MAX_CLIP_SEC);
    return clamp(value, minStart, Math.min(maxStart, dur));
  }, []);

  const clampEndSec = useCallback((value: number): number => {
    const start = inSecRef.current;
    const dur = durationRef.current;
    const minEnd = Math.min(dur, start + MIN_CLIP_SEC);
    const maxEnd = Math.min(dur, start + MAX_CLIP_SEC);
    return clamp(value, minEnd, maxEnd);
  }, []);

  const enforceBoundary = useCallback(() => {
    const video = videoRef.current;
    if (!video || !readyRef.current || video.seeking) return;
    const activeRange = rangeRef.current;
    const currentFps = fpsRef.current;

    if (activeRange.endIndex <= activeRange.startIndex) {
      video.pause();
      setPlaybackFrame(activeRange.startIndex);
      return;
    }

    if (loopRef.current) {
      setPlaybackFrame(activeRange.startIndex);
      video.currentTime = seekTimeForFrame(activeRange.startIndex, currentFps);
      if (video.paused) {
        void video.play().catch(() => undefined);
      }
      return;
    }

    video.pause();
    setPlaybackFrame(activeRange.endIndex);
    video.currentTime = seekTimeForFrame(activeRange.endIndex, currentFps);
  }, [setPlaybackFrame]);

  const enforceBoundaryRef = useRef(enforceBoundary);
  enforceBoundaryRef.current = enforceBoundary;

  const startPlayback = useCallback(() => {
    const video = videoRef.current;
    if (!video || !readyRef.current) return;
    setError(null);
    const activeRange = rangeRef.current;
    const currentFps = fpsRef.current;

    if (activeRange.endIndex <= activeRange.startIndex) {
      setPlaybackFrame(activeRange.startIndex);
      video.currentTime = seekTimeForFrame(activeRange.startIndex, currentFps);
      return;
    }

    const currentFrame = clamp(
      playheadFrameRef.current,
      activeRange.startIndex,
      activeRange.endIndex,
    );
    const restartFromIn =
      currentFrame < activeRange.startIndex || currentFrame >= activeRange.endIndex;
    const targetFrame = restartFromIn ? activeRange.startIndex : currentFrame;
    if (
      restartFromIn ||
      video.currentTime < activeRange.startIndex / currentFps - frameDuration * 0.5 ||
      video.currentTime >= outSecRef.current - frameDuration * 0.5
    ) {
      setPlaybackFrame(targetFrame);
      video.currentTime = seekTimeForFrame(targetFrame, currentFps);
    }

    void video.play().catch((err) => {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not start playback.');
    });
  }, [frameDuration, setPlaybackFrame]);

  const startPlaybackRef = useRef(startPlayback);
  startPlaybackRef.current = startPlayback;

  const pausePlayback = useCallback(() => {
    videoRef.current?.pause();
  }, []);

  const togglePlayback = useCallback(() => {
    const video = videoRef.current;
    if (!video || !readyRef.current) return;
    if (video.paused) startPlayback();
    else video.pause();
  }, [startPlayback]);

  const drainStepQueue = useCallback(async () => {
    if (stepDrainRef.current) return stepPromiseRef.current ?? Promise.resolve();
    stepDrainRef.current = true;
    const drain = (async () => {
      try {
        while (stepTargetRef.current !== null) {
          const targetIndex = stepTargetRef.current;
          stepTargetRef.current = null;
          await seekVideoTo(seekTimeForFrame(targetIndex, fpsRef.current));
        }
      } finally {
        stepDrainRef.current = false;
        if (stepTargetRef.current !== null) {
          void drainStepQueue();
        }
      }
    })();
    stepPromiseRef.current = drain;
    await drain;
  }, [seekVideoTo]);

  const stepFrame = useCallback(
    (direction: -1 | 1) => {
      const video = videoRef.current;
      if (!video || !readyRef.current) return;
      if (!video.paused) video.pause();
      const activeRange = rangeRef.current;
      if (activeRange.endIndex <= activeRange.startIndex) {
        seekToFrame(activeRange.startIndex);
        return;
      }
      const base = clamp(playheadFrameRef.current, activeRange.startIndex, activeRange.endIndex);
      const next = clamp(base + direction, activeRange.startIndex, activeRange.endIndex);
      if (next === base) return;
      playheadFrameRef.current = next;
      setPlayheadFrame(next);
      stepTargetRef.current = next;
      void drainStepQueue();
    },
    [drainStepQueue, seekToFrame],
  );

  const seekToStart = useCallback(() => {
    const video = videoRef.current;
    if (!video || !readyRef.current) return;
    seekToFrame(rangeRef.current.startIndex);
  }, [seekToFrame]);

  const seekToEnd = useCallback(() => {
    const video = videoRef.current;
    if (!video || !readyRef.current) return;
    seekToFrame(rangeRef.current.endIndex);
  }, [seekToFrame]);

  const seekBySeconds = useCallback((delta: number) => {
    const video = videoRef.current;
    if (!video || !readyRef.current) return;
    const activeRange = rangeRef.current;
    const currentFps = fpsRef.current;
    const currentSec = playheadFrameRef.current / currentFps;
    const nextSec = clamp(
      currentSec + delta,
      activeRange.startIndex / currentFps,
      activeRange.endIndex / currentFps,
    );
    const nextFrame = clamp(
      Math.round(nextSec * currentFps),
      activeRange.startIndex,
      activeRange.endIndex,
    );
    seekToFrame(nextFrame);
  }, [seekToFrame]);

  const applyDragAt = useCallback(
    (handle: DragHandle, seconds: number) => {
      const currentFps = fpsRef.current;
      const dur = durationRef.current;
      if (handle === 'start') {
        const next = clampStartSec(seconds);
        commitIn(next);
        const nextRange = frameRangeFor(
          next,
          outSecRef.current,
          dur,
          currentFps,
          frameCountRef.current,
        );
        seekToFrame(nextRange.startIndex);
        return;
      }
      if (handle === 'end') {
        const next = clampEndSec(seconds);
        commitOut(next);
        const nextRange = frameRangeFor(
          inSecRef.current,
          next,
          dur,
          currentFps,
          frameCountRef.current,
        );
        seekToFrame(nextRange.endIndex);
        return;
      }
      const activeRange = rangeRef.current;
      const nextFrame = clamp(
        Math.round(seconds * currentFps),
        activeRange.startIndex,
        activeRange.endIndex,
      );
      seekToFrame(nextFrame);
    },
    [clampEndSec, clampStartSec, commitIn, commitOut, seekToFrame],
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
    rangeRef.current = frameRangeFor(
      inSecRef.current,
      outSecRef.current,
      durationRef.current,
      fpsRef.current,
      frameCountRef.current,
    );

    const video = videoRef.current;
    if (
      resumeAfterDragRef.current &&
      dragWasPlayingRef.current &&
      video &&
      readyRef.current
    ) {
      const activeRange = rangeRef.current;
      const atEnd = playheadFrameRef.current >= activeRange.endIndex;
      if (!atEnd || loopRef.current) {
        startPlaybackRef.current();
      }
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
    stepTargetRef.current = null;
    const video = videoRef.current;
    const wasPlaying = Boolean(video && !video.paused);
    dragWasPlayingRef.current = wasPlaying;
    resumeAfterDragRef.current = wasPlaying;
    if (video && !video.paused) video.pause();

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
    const playX =
      ((playheadFrameRef.current / fpsRef.current) / dur) * rect.width;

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
      if (e.shiftKey) stepFrame(direction as -1 | 1);
      else seekBySeconds(direction);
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

  useImperativeHandle(
    ref,
    () => ({
      captureCurrentFrame: async () => {
        const video = videoRef.current;
        if (!video || !videoUrl || !readyRef.current) {
          throw new Error('Load a video first.');
        }

        // A capture always represents the frame on screen. Cancel any pending
        // frame-step target and let an in-flight seek settle first.
        stepTargetRef.current = null;
        if (stepPromiseRef.current) {
          await stepPromiseRef.current.catch(() => undefined);
        }
        if (!video.paused) video.pause();

        // If a seek is pending, wait until its frame is the one actually
        // presented. `seeked` alone can fire before the canvas source updates.
        let waitedForSeek = false;
        if (video.seeking) {
          try {
            await waitForEvent(video, 'seeked', 3000);
            waitedForSeek = true;
          } catch {
            throw new Error('The video did not finish seeking in time.');
          }
        }
        if (waitedForSeek) {
          if (typeof (video as VideoFrameCallbackVideo).requestVideoFrameCallback === 'function') {
            const targetTime = video.currentTime;
            const tolerance = Math.max(frameDuration * 1.5, 0.05);
            const startedAt = performance.now();
            while (
              presentedTimeRef.current == null ||
              Math.abs(presentedTimeRef.current - targetTime) > tolerance
            ) {
              if (performance.now() - startedAt > 3000) {
                throw new Error('The selected video frame is not ready yet. Try again.');
              }
              await new Promise<void>((resolve) => {
                window.setTimeout(resolve, 16);
              });
            }
          } else {
            await new Promise<void>((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
            });
          }
        } else if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
          await new Promise<void>((resolve, reject) => {
            const cleanup = () => {
              clearTimeout(timer);
              video.removeEventListener('loadeddata', onReady);
            };
            const onReady = () => {
              cleanup();
              resolve();
            };
            const timer = window.setTimeout(() => {
              cleanup();
              reject(new Error('Video frame is not ready yet. Scrub the timeline and try again.'));
            }, 3000);
            video.addEventListener('loadeddata', onReady);
          });
        }

        const file = await captureVideoFrameFile(video, 'video-frame.jpg', {
          mirror,
        });
        const activeRange = rangeRef.current;
        const currentFps = fpsRef.current;
        const capturedTime =
          presentedTimeRef.current != null ? presentedTimeRef.current : video.currentTime;
        const capturedFrame = clamp(
          frameIndexAtFrameTimestamp(capturedTime, currentFps),
          activeRange.startIndex,
          activeRange.endIndex,
        );
        setPlaybackFrame(capturedFrame);
        return file;
      },
    }),
    [mirror, setPlaybackFrame, videoUrl],
  );

  // Reset transient playback state when the staged source changes. The actual
  // media load is owned by the browser through the stable <video src>.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      docDragCleanupRef.current?.();
      docDragCleanupRef.current = null;
      cropDragCleanupRef.current?.();
      cropDragCleanupRef.current = null;
      videoRef.current?.pause();
    };
  }, []);

  useEffect(() => {
    stepTargetRef.current = null;
    presentedTimeRef.current = null;
    setPlaying(false);
    setReady(false);
    setError(null);
    setLoop(false);
    setCropMode(false);
    setNaturalSize(null);
    cropDragCleanupRef.current?.();
    cropDragCleanupRef.current = null;
    cropDragRef.current = null;
    setDraftCrop(committedCrop ? cloneVideoCrop(committedCrop) : { ...FULL_VIDEO_CROP });
    setDuration(fallbackDurationRef.current);
    const nextIn = parseTime(startTime, 0);
    const nextOut = parseTime(endTime, fallbackDurationRef.current);
    const nextRange = frameRangeFor(
      nextIn,
      nextOut,
      fallbackDurationRef.current,
      fpsRef.current,
      frameCountRef.current,
    );
    setPlaybackFrame(nextRange.startIndex);
    // Source changes are the only time the player is allowed to load from scratch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoUrl]);

  // A cached source (or a fast refresh) can already have data before React
  // attaches its media listeners. Reconcile the player state after mount.
  useEffect(() => {
    let raf = 0;
    const reconcile = () => {
      const video = videoRef.current;
      if (!video) return;
      if (Number.isFinite(video.duration) && video.duration > 0) {
        durationRef.current = video.duration;
        setDuration((current) => (Math.abs(current - video.duration) < 0.0005 ? current : video.duration));
      }
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setNaturalSize((current) =>
          current &&
          current.width === video.videoWidth &&
          current.height === video.videoHeight
            ? current
            : { width: video.videoWidth, height: video.videoHeight },
        );
      }
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) {
        setReady(true);
      }
      if (
        video.readyState >= HTMLMediaElement.HAVE_METADATA &&
        video.paused &&
        !video.seeking
      ) {
        const activeRange = rangeRef.current;
        const targetFrame = clamp(
          playheadFrameRef.current,
          activeRange.startIndex,
          activeRange.endIndex,
        );
        const targetTime = seekTimeForFrame(targetFrame, fpsRef.current);
        if (Math.abs(video.currentTime - targetTime) > 0.0005) {
          video.currentTime = targetTime;
        }
      }
    };
    reconcile();
    raf = requestAnimationFrame(reconcile);
    return () => cancelAnimationFrame(raf);
  }, [videoUrl]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) {
      setStageSize({ width: 0, height: 0 });
      return;
    }
    const update = () => {
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      setStageSize((current) =>
        current.width === width && current.height === height ? current : { width, height },
      );
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [videoUrl]);

  useEffect(() => {
    if (cropMode) return;
    setDraftCrop(committedCrop ? cloneVideoCrop(committedCrop) : { ...FULL_VIDEO_CROP });
  }, [committedCrop, cropMode]);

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

  useEffect(() => {
    if (duration > 0 || fallbackDuration <= 0) return;
    setDuration(fallbackDuration);
    durationRef.current = fallbackDuration;
  }, [duration, fallbackDuration]);

  // Keep the playhead inside the selected range when a bound changes.
  useEffect(() => {
    if (dragRef.current) return;
    const clamped = clamp(playheadFrameRef.current, range.startIndex, range.endIndex);
    if (clamped !== playheadFrameRef.current) {
      setPlaybackFrame(clamped);
    }
    const video = videoRef.current;
    if (
      readyRef.current &&
      video &&
      video.paused &&
      !video.seeking &&
      !stepDrainRef.current &&
      Math.abs(video.currentTime - seekTimeForFrame(clamped, fpsRef.current)) > frameDuration * 0.5
    ) {
      video.currentTime = seekTimeForFrame(clamped, fpsRef.current);
    }
  }, [range.startIndex, range.endIndex, ready, fps, frameDuration, setPlaybackFrame]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = effectiveVolumeToElement(previewVolume, 100);
  }, [previewVolume, videoUrl, ready]);

  // Keep the timeline in sync with frames actually presented by the browser.
  const handlePresentedFrameRef = useRef<(metadata: { mediaTime: number }) => void>(() => {});
  handlePresentedFrameRef.current = (metadata) => {
    presentedTimeRef.current = metadata.mediaTime;
    const video = videoRef.current;
    if (!video) return;
    const activeRange = rangeRef.current;
    const currentFps = fpsRef.current;

    if (video.paused) {
      if (dragRef.current || stepDrainRef.current || video.seeking) return;
      const presentedIndex = clamp(
        frameIndexAtFrameTimestamp(metadata.mediaTime, currentFps),
        activeRange.startIndex,
        activeRange.endIndex,
      );
      if (presentedIndex !== playheadFrameRef.current) {
        setPlaybackFrame(presentedIndex);
      }
      return;
    }

    const presentedIndex = clamp(
      frameIndexAtFrameTimestamp(metadata.mediaTime, currentFps),
      activeRange.startIndex,
      activeRange.endIndex,
    );
    if (presentedIndex !== playheadFrameRef.current) {
      setPlaybackFrame(presentedIndex);
    }
    if (metadata.mediaTime >= outSecRef.current - 0.001) {
      enforceBoundaryRef.current();
    }
  };

  useEffect(() => {
    const video = videoRef.current as VideoFrameCallbackVideo | null;
    if (!video || typeof video.requestVideoFrameCallback !== 'function') return;
    let cancelled = false;
    let callbackId = 0;
    const tick = (_now: number, metadata: { mediaTime: number }) => {
      if (cancelled) return;
      handlePresentedFrameRef.current(metadata);
      callbackId = video.requestVideoFrameCallback!(tick);
    };
    callbackId = video.requestVideoFrameCallback(tick);
    return () => {
      cancelled = true;
      video.cancelVideoFrameCallback?.(callbackId);
    };
  }, [videoUrl]);

  // Check the outgoing edge before the next excluded frame can be presented.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const video = videoRef.current;
      if (video && !video.paused) {
        const fd = 1 / fpsRef.current;
        if (video.currentTime + fd * 0.35 >= outSecRef.current) {
          enforceBoundaryRef.current();
        } else if (typeof (video as VideoFrameCallbackVideo).requestVideoFrameCallback !== 'function') {
          const activeRange = rangeRef.current;
          const index = clamp(
            frameIndexAtTime(video.currentTime, fpsRef.current),
            activeRange.startIndex,
            activeRange.endIndex,
          );
          if (index !== playheadFrameRef.current) setPlaybackFrame(index);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, setPlaybackFrame]);

  const pointerToFrame = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const stage = stageRef.current;
    if (!stage || naturalWidth <= 0 || naturalHeight <= 0) return null;
    const rect = stage.getBoundingClientRect();
    const frame = computeContainedFrameRect(rect.width, rect.height, naturalWidth, naturalHeight);
    if (frame.width <= 0 || frame.height <= 0) return null;
    return {
      x: clamp((clientX - rect.left - frame.left) / frame.width, 0, 1),
      y: clamp((clientY - rect.top - frame.top) / frame.height, 0, 1),
    };
  };

  const beginCropDrag = (
    e: React.PointerEvent<HTMLElement>,
    handle: CropDragHandle,
  ) => {
    if (e.button !== 0) return;
    const startPoint = pointerToFrame(e.clientX, e.clientY);
    if (!startPoint) return;
    e.preventDefault();
    e.stopPropagation();
    rootRef.current?.focus({ preventScroll: true });

    cropDragCleanupRef.current?.();
    cropDragRef.current = {
      handle,
      startX: startPoint.x,
      startY: startPoint.y,
      startCrop: cloneVideoCrop(draftCrop),
    };
    setCropDragHandle(handle);

    cropDragCleanupRef.current = bindDocumentPointerDrag({
      pointerId: e.pointerId,
      onMove: (clientX, clientY) => {
        const drag = cropDragRef.current;
        const point = pointerToFrame(clientX, clientY);
        if (!drag || !point) return;
        const dx = point.x - drag.startX;
        const dy = point.y - drag.startY;
        setDraftCrop(dragVideoCrop(drag.startCrop, drag.handle, dx, dy));
      },
      onEnd: () => {
        cropDragRef.current = null;
        cropDragCleanupRef.current = null;
        setCropDragHandle(null);
      },
    });
  };

  const enterCropMode = () => {
    if (!ready || naturalWidth <= 0 || naturalHeight <= 0) return;
    setDraftCrop(committedCrop ? cloneVideoCrop(committedCrop) : { ...FULL_VIDEO_CROP });
    setCropMode(true);
    rootRef.current?.focus({ preventScroll: true });
  };

  const finishCropMode = () => {
    const nextCrop = normalizeVideoCrop(draftCrop);
    onVideoCropChange?.(nextCrop);
    setDraftCrop(nextCrop ? cloneVideoCrop(nextCrop) : { ...FULL_VIDEO_CROP });
    setCropMode(false);
  };

  if (!videoUrl) return null;

  const currentFrame = displayFrameIndex;
  const currentSec = currentFrame / fps;
  const startPct = duration > 0 ? (inSec / duration) * 100 : 0;
  const endPct = duration > 0 ? (outSec / duration) * 100 : 0;
  const playheadPct = duration > 0 ? (currentSec / duration) * 100 : 0;
  const atStart = currentFrame <= range.startIndex;
  const atEnd = currentFrame >= range.endIndex;

  const showCropResult =
    !cropMode && committedCrop != null && stageSize.width > 0 && stageSize.height > 0;
  let contentStyle: CSSProperties = {
    position: 'absolute',
    inset: 0,
    overflow: 'hidden',
    borderRadius: 6,
  };
  let videoStyle: CSSProperties = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: 'contain',
  };
  if (showCropResult && committedCrop && naturalWidth > 0 && naturalHeight > 0) {
    const presentation = computeCroppedVideoStyles({
      naturalWidth,
      naturalHeight,
      crop: committedCrop,
      containerWidth: stageSize.width,
      containerHeight: stageSize.height,
      fit: 'contain',
    });
    contentStyle = { ...presentation.contentStyle, borderRadius: 6 };
    videoStyle = presentation.videoStyle;
  }

  // Mirror the composed preview (after crop), never the crop handles. Cropping
  // stays in source coordinates while crop mode is open.
  const displayContentStyle: CSSProperties =
    mirror && !cropMode ? { ...contentStyle, transform: 'scaleX(-1)' } : contentStyle;

  const frameRect = computeContainedFrameRect(
    stageSize.width,
    stageSize.height,
    naturalWidth,
    naturalHeight,
  );
  const cropPx = {
    left: frameRect.left + draftCrop.x * frameRect.width,
    top: frameRect.top + draftCrop.y * frameRect.height,
    width: draftCrop.width * frameRect.width,
    height: draftCrop.height * frameRect.height,
  };
  const cropRight = cropPx.left + cropPx.width;
  const cropBottom = cropPx.top + cropPx.height;
  const frameRight = frameRect.left + frameRect.width;
  const frameBottom = frameRect.top + frameRect.height;
  const cropOverlayReady = cropMode && ready && frameRect.width > 0 && frameRect.height > 0;
  const cropHatchStyle: CSSProperties = {
    backgroundImage:
      'repeating-linear-gradient(135deg, rgba(2,6,23,0.82) 0px, rgba(2,6,23,0.82) 6px, rgba(30,41,59,0.55) 6px, rgba(30,41,59,0.55) 12px)',
  };
  const cropHandles: Array<{
    key: CropDragHandle;
    left: number;
    top: number;
    cursor: string;
  }> = [
    { key: 'nw', left: cropPx.left, top: cropPx.top, cursor: 'nwse-resize' },
    { key: 'n', left: cropPx.left + cropPx.width / 2, top: cropPx.top, cursor: 'ns-resize' },
    { key: 'ne', left: cropRight, top: cropPx.top, cursor: 'nesw-resize' },
    { key: 'e', left: cropRight, top: cropPx.top + cropPx.height / 2, cursor: 'ew-resize' },
    { key: 'se', left: cropRight, top: cropBottom, cursor: 'nwse-resize' },
    { key: 's', left: cropPx.left + cropPx.width / 2, top: cropBottom, cursor: 'ns-resize' },
    { key: 'sw', left: cropPx.left, top: cropBottom, cursor: 'nesw-resize' },
    { key: 'w', left: cropPx.left, top: cropPx.top + cropPx.height / 2, cursor: 'ew-resize' },
  ];
  const cropLabel = cropMode ? draftCrop : committedCrop;
  const cropLabelDims =
    cropLabel && naturalWidth > 0 && naturalHeight > 0
      ? effectiveVideoDimensions(naturalWidth, naturalHeight, cropLabel)
      : null;

  return (
    <div
      ref={rootRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="sm:col-span-2 rounded-md border border-surface/70 bg-bg/40 p-3 outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
      aria-label="Video clip editor"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium">Video trim</h3>
          <span className="text-xs text-text-muted">
            Drag trim handles or the frame caret (max. {MAX_CLIP_SEC / 60} min).
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {cropLabelDims ? (
            <span className="rounded-full border border-surface bg-bg px-2 py-1 text-[11px] text-text-muted tabular-nums">
              Display {Math.round(cropLabelDims.width)} x {Math.round(cropLabelDims.height)}
            </span>
          ) : null}
          {cropMode ? (
            <>
              <button
                type="button"
                onClick={() => setDraftCrop({ ...FULL_VIDEO_CROP })}
                className="h-8 rounded-md border border-surface bg-bg px-3 text-xs font-medium text-text hover:border-accent"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={finishCropMode}
                className="h-8 rounded-md bg-accent px-3 text-xs font-medium text-white hover:brightness-110"
              >
                Done
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={enterCropMode}
              disabled={!ready || naturalWidth <= 0 || naturalHeight <= 0}
              className={
                'h-8 rounded-md border px-3 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40 ' +
                (committedCrop
                  ? 'border-accent bg-accent/20 text-white hover:brightness-110'
                  : 'border-surface bg-bg text-text hover:border-accent')
              }
            >
              {committedCrop ? 'Edit crop' : 'Crop display'}
            </button>
          )}
        </div>
      </div>

      {cropMode ? (
        <div className="mt-2 rounded-md border border-accent/40 bg-accent/10 px-3 py-2 text-xs text-text-muted">
          <span className="font-medium text-text">Crop display area:</span> drag the handles or move
          the selected area. Hatched regions stay visible here for reference but are hidden after
          Done and in the overlay. Use Reset + Done to remove the crop.
        </div>
      ) : null}

      <div
        ref={stageRef}
        className="relative mt-3 h-[min(31rem,70vh)] min-h-64 w-full overflow-visible rounded-md border border-surface bg-black"
      >
        <div style={displayContentStyle}>
          <video
            ref={videoRef}
            src={videoUrl}
            style={videoStyle}
            playsInline
            preload="auto"
            draggable={false}
            controls={false}
            onClick={(e) => {
              rootRef.current?.focus({ preventScroll: true });
              if (!ready || cropMode) return;
              e.preventDefault();
              togglePlayback();
            }}
          onLoadedMetadata={(e) => {
            const video = e.currentTarget;
            if (video.videoWidth > 0 && video.videoHeight > 0) {
              setNaturalSize({ width: video.videoWidth, height: video.videoHeight });
            }
            const mediaDuration =
              Number.isFinite(video.duration) && video.duration > 0
                ? video.duration
                : fallbackDurationRef.current;
            durationRef.current = mediaDuration;
            setDuration(mediaDuration);
            const maxOut =
              mediaDuration > 0
                ? clamp(outSecRef.current, inSecRef.current, mediaDuration)
                : outSecRef.current;
            const nextRange = frameRangeFor(
              inSecRef.current,
              Math.max(inSecRef.current + MIN_CLIP_SEC, maxOut),
              mediaDuration,
              fpsRef.current,
              frameCountRef.current,
            );
            const targetFrame = clamp(
              playheadFrameRef.current,
              nextRange.startIndex,
              nextRange.endIndex,
            );
            setPlaybackFrame(targetFrame);
            if (mediaDuration > 0) {
              const targetTime = seekTimeForFrame(targetFrame, fpsRef.current);
              if (Math.abs(video.currentTime - targetTime) > 0.0005) {
                video.currentTime = targetTime;
              }
            }
          }}
          onLoadedData={(e) => {
            const video = e.currentTarget;
            if (video.videoWidth > 0 && video.videoHeight > 0) {
              setNaturalSize({ width: video.videoWidth, height: video.videoHeight });
            }
            setReady(true);
            setError(null);
          }}
          onPlay={() => {
            setPlaying(true);
            setError(null);
          }}
          onPause={() => {
            setPlaying(false);
            const video = videoRef.current;
            if (
              video &&
              !video.seeking &&
              !dragRef.current &&
              !stepDrainRef.current &&
              readyRef.current
            ) {
              const activeRange = rangeRef.current;
              const currentFps = fpsRef.current;
              const index = clamp(
                frameIndexAtTime(video.currentTime, currentFps),
                activeRange.startIndex,
                activeRange.endIndex,
              );
              if (index !== playheadFrameRef.current) setPlaybackFrame(index);
            }
          }}
          onEnded={() => {
            setPlaying(false);
            enforceBoundaryRef.current();
          }}
          onError={() => {
            setReady(false);
            setPlaying(false);
            setError(
              'Could not load this video in the editor. Check whether its codec is supported by the browser.',
            );
          }}
          />
        </div>

        {cropOverlayReady ? (
          <>
            <div
              className="pointer-events-none absolute z-20"
              style={{
                ...cropHatchStyle,
                left: frameRect.left,
                top: frameRect.top,
                width: frameRect.width,
                height: Math.max(0, cropPx.top - frameRect.top),
              }}
            />
            <div
              className="pointer-events-none absolute z-20"
              style={{
                ...cropHatchStyle,
                left: frameRect.left,
                top: cropBottom,
                width: frameRect.width,
                height: Math.max(0, frameBottom - cropBottom),
              }}
            />
            <div
              className="pointer-events-none absolute z-20"
              style={{
                ...cropHatchStyle,
                left: frameRect.left,
                top: cropPx.top,
                width: Math.max(0, cropPx.left - frameRect.left),
                height: cropPx.height,
              }}
            />
            <div
              className="pointer-events-none absolute z-20"
              style={{
                ...cropHatchStyle,
                left: cropRight,
                top: cropPx.top,
                width: Math.max(0, frameRight - cropRight),
                height: cropPx.height,
              }}
            />

            <div
              role="group"
              aria-label="Crop display area"
              onPointerDown={(e) => beginCropDrag(e, 'move')}
              className={
                'absolute z-30 touch-none border-2 border-sky-200 shadow-[0_0_0_1px_rgba(0,0,0,0.65)] ' +
                (cropDragHandle === 'move' ? 'bg-sky-200/10' : 'bg-transparent')
              }
              style={{
                left: cropPx.left,
                top: cropPx.top,
                width: cropPx.width,
                height: cropPx.height,
                cursor: 'move',
              }}
            >
              <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-sky-100 tabular-nums">
                {Math.round(draftCrop.width * 100)}% x {Math.round(draftCrop.height * 100)}%
              </span>
            </div>

            {cropHandles.map((handle) => (
              <button
                key={handle.key}
                type="button"
                tabIndex={-1}
                aria-label={`Crop handle ${handle.key}`}
                onPointerDown={(e) => beginCropDrag(e, handle.key)}
                className="absolute z-40 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 touch-none rounded-sm border-2 border-sky-950 bg-sky-100 p-0 shadow"
                style={{ left: handle.left, top: handle.top, cursor: handle.cursor }}
              />
            ))}
          </>
        ) : null}

        {!ready && !error ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-md bg-black/50 text-sm text-white/80">
            Loading video...
          </div>
        ) : null}
        {error ? (
          <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-3 rounded-md bg-black/80 p-4 text-center text-sm text-red-200">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => {
                setError(null);
                videoRef.current?.load();
              }}
              className="rounded-md border border-white/30 px-3 py-1.5 text-white hover:border-white"
            >
              Retry
            </button>
          </div>
        ) : null}
      </div>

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
          onClick={() => stepFrame(-1)}
          disabled={!ready || atStart}
          title="Previous frame (Shift+Left)"
          aria-label="Previous frame"
          className="inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-md border border-surface bg-bg px-2 text-xs font-medium text-text hover:border-accent disabled:cursor-not-allowed disabled:opacity-35"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
            <path d="M15 5v14l-8-7zM18 5h2v14h-2z" />
          </svg>
          <span className="hidden sm:inline">Frame</span>
        </button>
        <button
          type="button"
          onClick={togglePlayback}
          disabled={!ready || range.endIndex <= range.startIndex}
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
          onClick={() => stepFrame(1)}
          disabled={!ready || atEnd}
          title="Next frame (Shift+Right)"
          aria-label="Next frame"
          className="inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-md border border-surface bg-bg px-2 text-xs font-medium text-text hover:border-accent disabled:cursor-not-allowed disabled:opacity-35"
        >
          <span className="hidden sm:inline">Frame</span>
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
            <path d="M9 5v14l8-7zM4 5h2v14H4z" transform="translate(6 0)" />
          </svg>
        </button>
        <button
          type="button"
          onClick={seekToEnd}
          disabled={!ready || atEnd}
          title="Go to last included frame (End)"
          aria-label="Go to last included frame"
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

      <div className="relative mt-4 px-2 pb-1">
        <div
          ref={trackRef}
          className="relative h-12 touch-none select-none rounded-md border border-surface bg-bg"
          onPointerDown={onTrackPointerDown}
        >
          <div
            className="pointer-events-none absolute inset-y-0 left-0 bg-black/45"
            style={{ width: `${Math.min(100, Math.max(0, startPct))}%` }}
          />
          <div
            className="pointer-events-none absolute inset-y-0 rounded-sm border-y border-sky-400/40 bg-sky-500/25"
            style={{
              left: `${startPct}%`,
              width: `${Math.max(0, endPct - startPct)}%`,
            }}
          />
          <div
            className="pointer-events-none absolute inset-y-0 right-0 bg-black/45"
            style={{ width: `${Math.min(100, Math.max(0, 100 - endPct))}%` }}
          />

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
                  const track = trackRef.current;
                  if (!track) return;
                  const rect = track.getBoundingClientRect();
                  const sec = clamp(
                    ((e.clientX - rect.left) / rect.width) * durationRef.current,
                    0,
                    durationRef.current,
                  );
                  beginDrag(e, 'start', sec);
                }}
                className="group absolute inset-y-0 z-30 w-5 -translate-x-1/2 cursor-ew-resize touch-none"
                style={{ left: `${startPct}%` }}
              >
                <div className="pointer-events-none absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 rounded bg-sky-100" />
                <div className="pointer-events-none absolute top-1/2 left-1/2 h-5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-sky-100/80 bg-sky-300 shadow" />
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
                  const track = trackRef.current;
                  if (!track) return;
                  const rect = track.getBoundingClientRect();
                  const sec = clamp(
                    ((e.clientX - rect.left) / rect.width) * durationRef.current,
                    0,
                    durationRef.current,
                  );
                  beginDrag(e, 'end', sec);
                }}
                className="group absolute inset-y-0 z-30 w-5 -translate-x-1/2 cursor-ew-resize touch-none"
                style={{ left: `${endPct}%` }}
              >
                <div className="pointer-events-none absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 rounded bg-sky-100" />
                <div className="pointer-events-none absolute top-1/2 left-1/2 h-5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-sky-100/80 bg-sky-300 shadow" />
              </div>

              <div
                className="pointer-events-none absolute inset-y-0 z-20 w-0.5 -translate-x-1/2 bg-amber-300 shadow-[0_0_8px_rgba(252,211,77,0.85)]"
                style={{ left: `${playheadPct}%` }}
              />
              <div
                role="slider"
                aria-label="Current frame position"
                aria-valuemin={inSec}
                aria-valuemax={outSec}
                aria-valuenow={currentSec}
                title="Current frame"
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  const track = trackRef.current;
                  if (!track) return;
                  const rect = track.getBoundingClientRect();
                  const sec = clamp(
                    ((e.clientX - rect.left) / rect.width) * durationRef.current,
                    0,
                    durationRef.current,
                  );
                  beginDrag(e, 'playhead', sec);
                }}
                className="absolute bottom-0 z-40 h-5 w-5 -translate-x-1/2 translate-y-1/2 cursor-grab touch-none rounded-full border-2 border-amber-200 bg-amber-300 shadow-md active:cursor-grabbing"
                style={{ left: `${playheadPct}%` }}
              />
            </>
          ) : null}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-text-muted tabular-nums">
        <p>
          Start <span className="font-mono text-text">{secondsToTimeString(inSec)}</span> - End{' '}
          <span className="font-mono text-text">{secondsToTimeString(outSec)}</span> - Frame{' '}
          <span className="font-mono text-text">{secondsToTimeString(currentSec)}</span>
        </p>
        <p>
          Frame {displayFrameIndex + 1} / {range.totalLastIndex + 1}
          {duration > 0 ? ` - ${fps.toFixed(fps % 1 === 0 ? 0 : 2)} fps` : ''}
        </p>
      </div>
      <p className="mt-1 text-[11px] text-text-muted">
        Click the editor, then use Space to play/pause, Left/Right for 1 s, Shift+Left/Right for one
        frame, Home/End for selection bounds, and L for loop. End is exclusive: the last included
        frame is shown before it.
      </p>
    </div>
  );
});

export default VideoClipEditor;
