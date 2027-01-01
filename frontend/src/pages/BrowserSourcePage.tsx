import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { api, type StageCategoryDto } from '../lib/api';
import { getBrowserSourceEventsUrl } from '../lib/overlay';
import {
  parseFadeOverride,
  resolvePlaybackFade,
  type PlaybackFade,
} from '../lib/stageFade';
import { parseBrowserSourceMode } from '../lib/videoOrientation';
import { effectiveVolumeToElement } from '../lib/volume';
import { computeVideoSlotLayout, type LayoutAreaDto, type VideoSlotLayout } from '../lib/layoutSlot';
import {
  computeCroppedVideoStyles,
  effectiveVideoDimensions,
  normalizeVideoCrop,
  type CroppedVideoStyles,
} from '../lib/videoCrop';
import { waitForVideoElementReady } from '../lib/mediaPreload';
import { runBrowserSourceFadeIn, waitForNextPaint, handoffBrowserSourceFadeInToCssVisible, releaseBrowserSourceFadeInHandoff } from '../lib/browserSourceFadeIn';
import TodoOverlayLayer from '../components/TodoOverlayLayer';
import {
  mergeItemHighlights,
  resolveItemHighlights,
  type TodoItemHighlight,
  type TodoItemHighlightMode,
  type TodoListOverlayDto,
} from '../lib/todoOverlay';

interface BrowserSourcePlayEvent {
  type: 'play';
  mediaUrl: string;
  mediaKind?: 'audio' | 'video' | 'image';
  volume?: number;
  playbackVolume?: number;
  width?: number;
  height?: number;
  orientation?: 'landscape' | 'portrait';
  stageCategoryId?: number;
  stageCategoryKey?: string;
  fadeInMs?: number;
  fadeOutMs?: number;
  mirror?: boolean;
  loop?: boolean;
  layoutArea?: LayoutAreaDto;
  videoCrop?: { x: number; y: number; width: number; height: number };
  displayDurationSec?: number;
  minimumDisplaySec?: number;
  playbackToken?: string;
  queueItemId?: number;
  maxDisplayDurationSec?: number;
}

interface BrowserSourceStopEvent {
  type: 'stop';
}

interface BrowserSourceTodoShowEvent {
  type: 'todo_show';
  list: TodoListOverlayDto;
  highlight_item_id?: number;
  highlight_item_mode?: TodoItemHighlightMode;
}

interface BrowserSourceTodoHideEvent {
  type: 'todo_hide';
}

interface BrowserSourceTodoSyncEvent {
  type: 'todo_sync';
  list: TodoListOverlayDto;
  highlight_item_id?: number;
  highlight_item_mode?: TodoItemHighlightMode;
}

type BrowserSourceSseEvent =
  | BrowserSourcePlayEvent
  | BrowserSourceStopEvent
  | BrowserSourceTodoShowEvent
  | BrowserSourceTodoHideEvent
  | BrowserSourceTodoSyncEvent;

type TodoPhase = 'hidden' | 'entering' | 'visible' | 'exiting';

function waitForVideoMetadata(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve, reject) => {
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
      resolve();
      return;
    }
    const onLoaded = () => {
      video.removeEventListener('error', onError);
      resolve();
    };
    const onError = () => {
      video.removeEventListener('loadedmetadata', onLoaded);
      reject(new Error('video_load_failed'));
    };
    video.addEventListener('loadedmetadata', onLoaded, { once: true });
    video.addEventListener('error', onError, { once: true });
  });
}

function sendPlaybackAck(
  token: string,
  phase: 'started' | 'completed' | 'failed',
): void {
  void fetch(
    `/api/browser-source/playback/${encodeURIComponent(token)}/${phase}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      keepalive: true,
    },
  ).catch(() => {
    /* Acknowledgements are best-effort; the backend watchdog recovers. */
  });
}

function resolveMediaUrl(mediaUrl: string): string {
  if (/^https?:\/\//i.test(mediaUrl)) return mediaUrl;
  const path = mediaUrl.startsWith('/') ? mediaUrl : `/${mediaUrl}`;
  return `${window.location.origin}${path}`;
}

function isExternalMediaUrl(mediaUrl: string): boolean {
  return /^https?:\/\//i.test(mediaUrl);
}

function resolveSlotMediaDimensions(
  mediaUrl: string,
  event: BrowserSourcePlayEvent,
  naturalWidth: number,
  naturalHeight: number,
): { width: number; height: number } {
  if (isExternalMediaUrl(mediaUrl)) {
    return {
      width: event.width && event.width > 0 ? event.width : naturalWidth || 16,
      height: event.height && event.height > 0 ? event.height : naturalHeight || 9,
    };
  }
  return {
    width: naturalWidth || event.width || 16,
    height: naturalHeight || event.height || 9,
  };
}

function resolveSlotObjectFit(
  layout: VideoSlotLayout,
  mediaUrl: string,
): VideoSlotLayout['videoObjectFit'] {
  if (isExternalMediaUrl(mediaUrl)) return 'cover';
  return layout.videoObjectFit;
}

function waitForImageLoad(image: HTMLImageElement): Promise<void> {
  return new Promise((resolve, reject) => {
    if (image.complete && image.naturalWidth > 0) {
      resolve();
      return;
    }
    image.addEventListener('load', () => resolve(), { once: true });
    image.addEventListener('error', () => reject(new Error('image_load_failed')), { once: true });
  });
}

function browserSourceMediaFadeClass(visible: boolean): string {
  return visible ? 'browser-source-media is-visible' : 'browser-source-media';
}

function resolveMinimumDisplayLoop(
  video: HTMLVideoElement,
  minimumDisplaySec?: number,
): boolean {
  const minSec = Number(minimumDisplaySec);
  if (!Number.isFinite(minSec) || minSec <= 0) return false;
  const naturalSec =
    Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
  if (naturalSec <= 0) return false;
  return naturalSec < minSec;
}

function resolveVideoCropStyles(
  event: BrowserSourcePlayEvent,
  fullWidth: number,
  fullHeight: number,
  layout: VideoSlotLayout | null,
): CroppedVideoStyles | null {
  if (event.mediaKind !== 'video') return null;
  const crop = normalizeVideoCrop(event.videoCrop);
  if (!crop || fullWidth <= 0 || fullHeight <= 0) return null;

  if (layout) {
    if (event.layoutArea?.is_fullscreen === 1) {
      return computeCroppedVideoStyles({
        naturalWidth: fullWidth,
        naturalHeight: fullHeight,
        crop,
        containerWidth: window.innerWidth,
        containerHeight: window.innerHeight,
        fit: 'cover',
      });
    }
    return computeCroppedVideoStyles({
      naturalWidth: fullWidth,
      naturalHeight: fullHeight,
      crop,
      containerWidth: layout.slotWidth,
      containerHeight: layout.slotHeight,
      fit: 'fill',
    });
  }

  return computeCroppedVideoStyles({
    naturalWidth: fullWidth,
    naturalHeight: fullHeight,
    crop,
    containerWidth: window.innerWidth,
    containerHeight: window.innerHeight,
    fit: 'cover',
  });
}

function commitVideoSlotLayout(
  mode: ReturnType<typeof parseBrowserSourceMode>,
  event: BrowserSourcePlayEvent,
  mediaUrl: string,
  naturalWidth: number,
  naturalHeight: number,
  setSlotMediaUrl: (url: string | null) => void,
  setVideoSlotLayout: (layout: VideoSlotLayout | null) => void,
  setVideoCropStyles: (styles: CroppedVideoStyles | null) => void,
): void {
  const fullDims = resolveSlotMediaDimensions(mediaUrl, event, naturalWidth, naturalHeight);
  if (mode === 'stage' && event.layoutArea) {
    const crop = event.mediaKind === 'video' ? normalizeVideoCrop(event.videoCrop) : null;
    const layoutDims = crop
      ? effectiveVideoDimensions(fullDims.width, fullDims.height, crop)
      : fullDims;
    const layout = computeVideoSlotLayout(
      window.innerWidth,
      window.innerHeight,
      event.layoutArea,
      layoutDims.width,
      layoutDims.height,
    );
    const cropStyles = resolveVideoCropStyles(event, fullDims.width, fullDims.height, layout);
    flushSync(() => {
      setSlotMediaUrl(mediaUrl);
      setVideoSlotLayout(layout);
      setVideoCropStyles(cropStyles);
    });
    return;
  }
  const cropStyles = resolveVideoCropStyles(event, fullDims.width, fullDims.height, null);
  flushSync(() => {
    setSlotMediaUrl(null);
    setVideoSlotLayout(null);
    setVideoCropStyles(cropStyles);
  });
}

function clearVideoSlotLayout(
  setSlotMediaUrl: (url: string | null) => void,
  setVideoSlotLayout: (layout: VideoSlotLayout | null) => void,
  setSlotFrameReady: (ready: boolean) => void,
  setVideoCropStyles: (styles: CroppedVideoStyles | null) => void,
): void {
  flushSync(() => {
    setSlotMediaUrl(null);
    setVideoSlotLayout(null);
    setSlotFrameReady(false);
    setVideoCropStyles(null);
  });
}

function isAudioPlayEvent(event: BrowserSourcePlayEvent): boolean {
  if (event.mediaKind === 'audio') return true;
  if (event.mediaKind === 'video' || event.mediaKind === 'image') return false;
  return /\/audio(?:\?|$)/i.test(event.mediaUrl);
}

function isImagePlayEvent(event: BrowserSourcePlayEvent): boolean {
  return event.mediaKind === 'image';
}

export default function BrowserSourcePage() {
  const [searchParams] = useSearchParams();
  const mode = useMemo(
    () => parseBrowserSourceMode(searchParams.get('mode')),
    [searchParams],
  );
  const stageCategoryKey = useMemo(
    () =>
      mode === 'stage'
        ? searchParams.get('category')?.trim() || 'default'
        : null,
    [mode, searchParams],
  );
  const urlFadeInMs = useMemo(
    () => parseFadeOverride(searchParams.get('fade_in_ms')),
    [searchParams],
  );
  const urlFadeOutMs = useMemo(
    () => parseFadeOverride(searchParams.get('fade_out_ms')),
    [searchParams],
  );
  const [stageCategory, setStageCategory] = useState<StageCategoryDto | null>(null);
  const [stageCategoryError, setStageCategoryError] = useState<string | null>(null);
  const [activeFade, setActiveFade] = useState<PlaybackFade>({ inMs: 400, outMs: 400 });
  const fadeRef = useRef<PlaybackFade>({ inMs: 400, outMs: 400 });

  useEffect(() => {
    if (mode !== 'stage' || !stageCategoryKey) {
      setStageCategory(null);
      setStageCategoryError(null);
      return;
    }
    let cancelled = false;
    setStageCategory(null);
    setStageCategoryError(null);
    void api
      .getStageCategoryByKey(stageCategoryKey)
      .then((category) => {
        if (!cancelled) setStageCategory(category);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setStageCategoryError(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [mode, stageCategoryKey]);

  const videoRef = useRef<HTMLVideoElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const generationRef = useRef(0);
  const [visible, setVisible] = useState(false);
  const [slotFrameReady, setSlotFrameReady] = useState(false);
  const [showingImage, setShowingImage] = useState(false);
  const [mirrored, setMirrored] = useState(false);
  const [videoSlotLayout, setVideoSlotLayout] = useState<VideoSlotLayout | null>(null);
  const [videoCropStyles, setVideoCropStyles] = useState<CroppedVideoStyles | null>(null);
  const [slotMediaUrl, setSlotMediaUrl] = useState<string | null>(null);
  const [todoList, setTodoList] = useState<TodoListOverlayDto | null>(null);
  const [todoEnterList, setTodoEnterList] = useState<TodoListOverlayDto | null>(null);
  const [todoPhase, setTodoPhase] = useState<TodoPhase>('hidden');
  const [highlightedItems, setHighlightedItems] = useState<Map<number, TodoItemHighlightMode>>(
    () => new Map(),
  );
  const todoListRef = useRef<TodoListOverlayDto | null>(null);
  const todoPhaseRef = useRef<TodoPhase>('hidden');
  const pendingTodoListRef = useRef<TodoListOverlayDto | null>(null);
  const pendingHighlightItemsRef = useRef<TodoItemHighlight[]>([]);
  const fadeOutFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const imageEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fadeOutStartedRef = useRef(false);
  const videoLoopsRef = useRef(false);
  const useMinDisplayTimerRef = useRef(false);
  const detachEndWatchRef = useRef<(() => void) | null>(null);
  const mediaFadeTargetRef = useRef<HTMLDivElement | null>(null);
  const fadeInCancelRef = useRef<(() => void) | null>(null);
  const trackedPlaybackRef = useRef<{
    token: string;
    generation: number;
    started: boolean;
    completed: boolean;
    failed: boolean;
  } | null>(null);

  const failTrackedPlayback = useCallback(() => {
    const active = trackedPlaybackRef.current;
    if (!active || active.completed || active.failed) return;
    active.failed = true;
    sendPlaybackAck(active.token, 'failed');
  }, []);

  const beginTrackedPlayback = useCallback(
    (event: BrowserSourcePlayEvent, generation: number) => {
      const previous = trackedPlaybackRef.current;
      if (
        previous &&
        previous.token !== event.playbackToken &&
        !previous.completed &&
        !previous.failed
      ) {
        previous.failed = true;
        sendPlaybackAck(previous.token, 'failed');
      }
      trackedPlaybackRef.current = event.playbackToken
        ? {
            token: event.playbackToken,
            generation,
            started: false,
            completed: false,
            failed: false,
          }
        : null;
    },
    [],
  );

  const markTrackedStarted = useCallback((generation: number) => {
    const active = trackedPlaybackRef.current;
    if (
      !active ||
      active.generation !== generation ||
      active.started ||
      active.completed ||
      active.failed
    ) {
      return;
    }
    active.started = true;
    sendPlaybackAck(active.token, 'started');
  }, []);

  const markTrackedCompleted = useCallback(() => {
    const active = trackedPlaybackRef.current;
    if (!active || active.completed || active.failed) return;
    active.completed = true;
    sendPlaybackAck(active.token, 'completed');
  }, []);

  const markTrackedFailed = useCallback((generation: number) => {
    const active = trackedPlaybackRef.current;
    if (
      !active ||
      active.generation !== generation ||
      active.completed ||
      active.failed
    ) {
      return;
    }
    active.failed = true;
    sendPlaybackAck(active.token, 'failed');
  }, []);

  const cancelFadeIn = useCallback(() => {
    fadeInCancelRef.current?.();
    fadeInCancelRef.current = null;
  }, []);

  const beginMediaFadeIn = useCallback(
    (gen: number, fadeInMs: number, onReveal?: () => void) => {
      void (async () => {
        await waitForNextPaint();
        if (gen !== generationRef.current) return;

        setSlotFrameReady(true);
        onReveal?.();

        if (fadeInMs <= 0) {
          flushSync(() => setVisible(true));
          return;
        }

        const { finished, cancel } = runBrowserSourceFadeIn(
          mediaFadeTargetRef.current,
          fadeInMs,
        );
        fadeInCancelRef.current = cancel;

        try {
          await finished;
          if (gen !== generationRef.current) return;
          fadeInCancelRef.current = null;

          const fadeEl = mediaFadeTargetRef.current;
          fadeEl?.classList.add('is-fade-commit');
          flushSync(() => setVisible(true));
          handoffBrowserSourceFadeInToCssVisible(fadeEl);
          requestAnimationFrame(() => releaseBrowserSourceFadeInHandoff(fadeEl));
        } catch {
          fadeInCancelRef.current = null;
        }
      })();
    },
    [],
  );

  const clearFadeOutFallback = useCallback(() => {
    if (fadeOutFallbackRef.current) {
      clearTimeout(fadeOutFallbackRef.current);
      fadeOutFallbackRef.current = null;
    }
  }, []);

  const detachEndWatch = useCallback(() => {
    detachEndWatchRef.current?.();
    detachEndWatchRef.current = null;
  }, []);

  useEffect(() => {
    todoPhaseRef.current = todoPhase;
  }, [todoPhase]);

  useEffect(() => {
    todoListRef.current = todoList;
  }, [todoList]);

  const clearImageEndTimer = useCallback(() => {
    if (imageEndTimerRef.current) {
      clearTimeout(imageEndTimerRef.current);
      imageEndTimerRef.current = null;
    }
  }, []);

  const clearVideo = useCallback(() => {
    videoLoopsRef.current = false;
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    video.loop = false;
    video.removeAttribute('src');
    video.load();
  }, []);

  const clearAudio = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }, []);

  const clearImage = useCallback(() => {
    const image = imageRef.current;
    if (!image) return;
    image.removeAttribute('src');
    setShowingImage(false);
  }, []);

  const stopAllPlayback = useCallback(() => {
    failTrackedPlayback();
    generationRef.current += 1;
    clearFadeOutFallback();
    clearImageEndTimer();
    detachEndWatch();
    cancelFadeIn();
    fadeOutStartedRef.current = false;
    videoLoopsRef.current = false;
    useMinDisplayTimerRef.current = false;
    setVisible(false);
    setMirrored(false);
    setSlotFrameReady(false);
    clearVideo();
    clearImage();
    clearAudio();
    setVideoSlotLayout(null);
    setVideoCropStyles(null);
    setSlotMediaUrl(null);
  }, [cancelFadeIn, clearAudio, clearFadeOutFallback, clearImage, clearImageEndTimer, clearVideo, detachEndWatch, failTrackedPlayback]);

  const addHighlightedItems = useCallback((highlights: TodoItemHighlight[]) => {
    if (highlights.length === 0) return;
    setHighlightedItems((prev) => {
      const next = new Map(prev);
      for (const { itemId, mode } of highlights) next.set(itemId, mode);
      return next;
    });
  }, []);

  const handleHighlightAnimationEnd = useCallback((itemId: number) => {
    setHighlightedItems((prev) => {
      if (!prev.has(itemId)) return prev;
      const next = new Map(prev);
      next.delete(itemId);
      return next;
    });
  }, []);

  const queueHighlights = useCallback(
    (highlights: TodoItemHighlight[], deferUntilVisible: boolean) => {
      if (highlights.length === 0) return;
      if (deferUntilVisible) {
        pendingHighlightItemsRef.current = mergeItemHighlights(
          pendingHighlightItemsRef.current,
          highlights,
        );
        return;
      }
      addHighlightedItems(highlights);
    },
    [addHighlightedItems],
  );

  const resolveEventHighlight = useCallback(
    (
      previous: TodoListOverlayDto | null,
      next: TodoListOverlayDto,
      highlightItemId?: number,
      highlightItemMode?: TodoItemHighlightMode,
    ): TodoItemHighlight[] => {
      const explicit =
        highlightItemId != null && highlightItemMode != null
          ? { itemId: highlightItemId, mode: highlightItemMode }
          : undefined;
      return resolveItemHighlights(previous, next, explicit);
    },
    [],
  );

  const showTodoList = useCallback(
    (list: TodoListOverlayDto, highlightItemId?: number, highlightItemMode?: TodoItemHighlightMode) => {
      const current = todoListRef.current;
      const phase = todoPhaseRef.current;
      const highlights = resolveEventHighlight(
        current,
        list,
        highlightItemId,
        highlightItemMode,
      );

      if (
        current?.id === list.id &&
        (phase === 'visible' || phase === 'entering')
      ) {
        queueHighlights(highlights, phase === 'entering');
        setTodoList(list);
        return;
      }

      pendingHighlightItemsRef.current = highlights;

      if (!current || phase === 'hidden') {
        pendingTodoListRef.current = null;
        setTodoEnterList(null);
        setTodoList(list);
        setTodoPhase('entering');
        return;
      }

      pendingTodoListRef.current = list;
      if (phase !== 'exiting') {
        setTodoPhase('exiting');
      }
    },
    [queueHighlights, resolveEventHighlight],
  );

  const completeTodoEnter = useCallback(() => {
    addHighlightedItems(pendingHighlightItemsRef.current);
    pendingHighlightItemsRef.current = [];
    setTodoPhase('visible');
    setTodoEnterList(null);
  }, [addHighlightedItems]);

  const hideTodoComplete = useCallback(() => {
    const pending = pendingTodoListRef.current;
    if (pending) {
      pendingTodoListRef.current = null;
      setTodoEnterList(pending);
      setTodoList(null);
      setTodoPhase('hidden');
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setTodoList(pending);
          setTodoPhase('entering');
        });
      });
      return;
    }
    setTodoEnterList(null);
    setTodoList(null);
    setTodoPhase('hidden');
  }, []);

  const startTodoHide = useCallback(() => {
    pendingTodoListRef.current = null;
    pendingHighlightItemsRef.current = [];
    setTodoEnterList(null);
    setHighlightedItems(new Map());
    setTodoPhase((current) => (current === 'hidden' ? current : 'exiting'));
  }, []);

  const finishFadeOut = useCallback(() => {
    markTrackedCompleted();
    clearFadeOutFallback();
    clearImageEndTimer();
    setSlotFrameReady(false);
    setMirrored(false);
    setVideoSlotLayout(null);
    setVideoCropStyles(null);
    setSlotMediaUrl(null);
    const video = videoRef.current;
    const image = imageRef.current;
    if (video?.getAttribute('src')) clearVideo();
    if (image?.getAttribute('src')) clearImage();
  }, [clearFadeOutFallback, clearImage, clearImageEndTimer, clearVideo, markTrackedCompleted]);

  const startFadeOut = useCallback(() => {
    if (fadeOutStartedRef.current) return;
    fadeOutStartedRef.current = true;
    detachEndWatch();
    clearFadeOutFallback();
    if (fadeInCancelRef.current) {
      const fadeEl = mediaFadeTargetRef.current;
      cancelFadeIn();
      fadeEl?.classList.add('is-fade-commit');
      flushSync(() => setVisible(true));
      handoffBrowserSourceFadeInToCssVisible(fadeEl);
      releaseBrowserSourceFadeInHandoff(fadeEl);
    }
    setVisible(false);
    const outMs = fadeRef.current.outMs;
    if (outMs <= 0) {
      finishFadeOut();
      return;
    }
    fadeOutFallbackRef.current = setTimeout(finishFadeOut, outMs + 50);
  }, [cancelFadeIn, clearFadeOutFallback, detachEndWatch, finishFadeOut]);

  const attachFadeOutWatch = useCallback(
    (
      video: HTMLVideoElement,
      minimumDisplaySec?: number,
      loop = false,
      maxDisplayDurationSec?: number,
    ) => {
      detachEndWatch();
      clearImageEndTimer();
      fadeOutStartedRef.current = false;

      // Paid looping clips keep looping until the configured duration, then
      // fade out normally and acknowledge completion.
      const maxSec = Number(maxDisplayDurationSec);
      if (Number.isFinite(maxSec) && maxSec > 0) {
        useMinDisplayTimerRef.current = true;
        const outMs = fadeRef.current.outMs;
        const fadeLeadSec = outMs > 0 ? outMs / 1000 + 0.1 : 0;
        const fadeLeadMs = Math.max(0, (maxSec - fadeLeadSec) * 1000);
        imageEndTimerRef.current = setTimeout(() => {
          startFadeOut();
        }, fadeLeadMs);
        return;
      }

      // Looping clips never fade out or end on their own; they only stop via
      // an explicit stop or when another play event replaces them.
      if (loop) {
        useMinDisplayTimerRef.current = false;
        return;
      }

      const minSec = Number(minimumDisplaySec);
      const hasMinimum = Number.isFinite(minSec) && minSec > 0;
      useMinDisplayTimerRef.current = hasMinimum;

      const outMs = fadeRef.current.outMs;
      const fadeLeadSec = outMs > 0 ? outMs / 1000 + 0.1 : 0;

      if (hasMinimum) {
        const naturalSec =
          Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
        const totalSec = Math.max(minSec, naturalSec);
        const fadeLeadMs = Math.max(0, (totalSec - fadeLeadSec) * 1000);
        imageEndTimerRef.current = setTimeout(() => {
          startFadeOut();
        }, fadeLeadMs);
        return;
      }

      // A disabled fade-out must not end the clip early. With no minimum
      // display time the video's `ended` event performs the hard cut.
      if (outMs <= 0) return;

      const onTimeUpdate = () => {
        const dur = video.duration;
        if (!Number.isFinite(dur) || dur <= 0) return;
        if (dur - video.currentTime > fadeLeadSec) return;
        startFadeOut();
      };

      video.addEventListener('timeupdate', onTimeUpdate);
      detachEndWatchRef.current = () => {
        video.removeEventListener('timeupdate', onTimeUpdate);
      };
    },
    [clearImageEndTimer, detachEndWatch, startFadeOut],
  );

  const commitFade = useCallback((fade: PlaybackFade) => {
    fadeRef.current = fade;
    setActiveFade(fade);
  }, []);

  const resolveFadeForEvent = useCallback(
    (event: BrowserSourcePlayEvent): PlaybackFade =>
      resolvePlaybackFade({
        eventFadeInMs: event.fadeInMs,
        eventFadeOutMs: event.fadeOutMs,
        category: stageCategory,
        urlFadeInMs,
        urlFadeOutMs,
        legacyMode: mode !== 'stage',
      }),
    [mode, stageCategory, urlFadeInMs, urlFadeOutMs],
  );

  const playVideoClip = useCallback(
    async (event: BrowserSourcePlayEvent) => {
      const video = videoRef.current;
      if (!video) return;

      const fade = resolveFadeForEvent(event);
      commitFade(fade);
      setMirrored(event.mirror === true);
      const gen = ++generationRef.current;
      beginTrackedPlayback(event, gen);
      clearAudio();
      clearImage();
      clearImageEndTimer();
      clearFadeOutFallback();
      detachEndWatch();
      fadeOutStartedRef.current = false;
      videoLoopsRef.current = false;
      cancelFadeIn();
      setVisible(false);
      setShowingImage(false);
      useMinDisplayTimerRef.current = false;
      setVideoCropStyles(null);
      if (mode === 'stage') {
        clearVideoSlotLayout(
          setSlotMediaUrl,
          setVideoSlotLayout,
          setSlotFrameReady,
          setVideoCropStyles,
        );
      }
      video.volume = effectiveVolumeToElement(event.volume, event.playbackVolume);
      const resolvedUrl = resolveMediaUrl(event.mediaUrl);
      const external = isExternalMediaUrl(event.mediaUrl);
      video.loop = false;
      video.preload = external ? 'auto' : 'metadata';
      video.src = resolvedUrl;

      try {
        if (external) {
          await waitForVideoElementReady(video);
        } else {
          await waitForVideoMetadata(video);
        }
        if (gen !== generationRef.current) return;

        commitVideoSlotLayout(
          mode,
          event,
          event.mediaUrl,
          video.videoWidth,
          video.videoHeight,
          setSlotMediaUrl,
          setVideoSlotLayout,
          setVideoCropStyles,
        );

        attachFadeOutWatch(
          video,
          event.minimumDisplaySec,
          event.loop === true,
          event.maxDisplayDurationSec,
        );
        const shouldLoop =
          event.loop === true ||
          resolveMinimumDisplayLoop(video, event.minimumDisplaySec);
        video.loop = shouldLoop;
        videoLoopsRef.current = shouldLoop;
        video.pause();
        video.currentTime = 0;
        beginMediaFadeIn(gen, fade.inMs, () => {
          void video
            .play()
            .then(() => {
              if (gen === generationRef.current) markTrackedStarted(gen);
            })
            .catch(() => {
              if (gen === generationRef.current) {
                markTrackedFailed(gen);
                startFadeOut();
              }
            });
        });
      } catch {
        if (gen === generationRef.current) {
          markTrackedFailed(gen);
          startFadeOut();
        }
      }
    },
    [attachFadeOutWatch, beginMediaFadeIn, beginTrackedPlayback, cancelFadeIn, clearAudio, clearFadeOutFallback, clearImage, clearImageEndTimer, commitFade, detachEndWatch, markTrackedFailed, markTrackedStarted, resolveFadeForEvent, startFadeOut, mode],
  );

  const playImageClip = useCallback(
    async (event: BrowserSourcePlayEvent) => {
      const image = imageRef.current;
      if (!image) return;

      const fade = resolveFadeForEvent(event);
      commitFade(fade);
      setMirrored(false);
      const gen = ++generationRef.current;
      beginTrackedPlayback(event, gen);
      clearAudio();
      clearVideo();
      clearImageEndTimer();
      clearFadeOutFallback();
      detachEndWatch();
      fadeOutStartedRef.current = false;
      cancelFadeIn();
      setVisible(false);
      setShowingImage(true);
      setVideoCropStyles(null);
      if (mode === 'stage') {
        clearVideoSlotLayout(
          setSlotMediaUrl,
          setVideoSlotLayout,
          setSlotFrameReady,
          setVideoCropStyles,
        );
      }

      const durationSec = Number(event.displayDurationSec);
      const safeDurationSec =
        Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 3;

      image.src = resolveMediaUrl(event.mediaUrl);

      try {
        await waitForImageLoad(image);
        if (gen !== generationRef.current) return;

        commitVideoSlotLayout(
          mode,
          event,
          event.mediaUrl,
          image.naturalWidth,
          image.naturalHeight,
          setSlotMediaUrl,
          setVideoSlotLayout,
          setVideoCropStyles,
        );

        beginMediaFadeIn(gen, fade.inMs);
        markTrackedStarted(gen);

        const fadeLeadSec = fade.outMs > 0 ? fade.outMs / 1000 + 0.1 : 0;
        const fadeLeadMs = Math.max(0, (safeDurationSec - fadeLeadSec) * 1000);
        imageEndTimerRef.current = setTimeout(() => {
          if (gen !== generationRef.current) return;
          startFadeOut();
        }, fadeLeadMs);
      } catch {
        if (gen === generationRef.current) {
          markTrackedFailed(gen);
          startFadeOut();
        }
      }
    },
    [
      beginMediaFadeIn,
      beginTrackedPlayback,
      cancelFadeIn,
      markTrackedFailed,
      markTrackedStarted,
      clearAudio,
      clearFadeOutFallback,
      clearImageEndTimer,
      clearVideo,
      commitFade,
      resolveFadeForEvent,
      detachEndWatch,
      mode,
      startFadeOut,
    ],
  );

  const playAudioClip = useCallback(
    async (event: BrowserSourcePlayEvent) => {
      const audio = audioRef.current;
      if (!audio) return;

      const gen = ++generationRef.current;
      beginTrackedPlayback(event, gen);
      clearVideo();
      clearImage();
      setShowingImage(false);
      clearFadeOutFallback();
      detachEndWatch();
      fadeOutStartedRef.current = false;

      audio.volume = effectiveVolumeToElement(event.volume, event.playbackVolume);
      audio.src = resolveMediaUrl(event.mediaUrl);

      try {
        audio.currentTime = 0;
        await audio.play();
        if (gen !== generationRef.current) {
          audio.pause();
          audio.removeAttribute('src');
          audio.load();
          return;
        }
        markTrackedStarted(gen);
      } catch {
        if (gen === generationRef.current) {
          markTrackedFailed(gen);
          clearAudio();
        }
      }
    },
    [beginTrackedPlayback, clearAudio, clearFadeOutFallback, clearVideo, detachEndWatch, markTrackedFailed, markTrackedStarted],
  );

  useEffect(() => {
    document.documentElement.classList.add('browser-source-root');
    document.body.classList.add('browser-source-root');
    return () => {
      document.documentElement.classList.remove('browser-source-root');
      document.body.classList.remove('browser-source-root');
      clearFadeOutFallback();
      clearImageEndTimer();
      detachEndWatch();
    };
  }, [clearFadeOutFallback, clearImageEndTimer, detachEndWatch]);

  useEffect(() => {
    if (mode === 'stage' && !stageCategory) return;
    const source = new EventSource(
      getBrowserSourceEventsUrl(mode, stageCategory?.key),
    );

    source.onmessage = (message) => {
      let event: BrowserSourceSseEvent;
      try {
        event = JSON.parse(message.data) as BrowserSourceSseEvent;
      } catch {
        return;
      }

      if (event.type === 'stop') {
        stopAllPlayback();
        return;
      }

      if (event.type === 'todo_show') {
        showTodoList(event.list, event.highlight_item_id, event.highlight_item_mode);
        return;
      }

      if (event.type === 'todo_hide') {
        startTodoHide();
        return;
      }

      if (event.type === 'todo_sync') {
        const prev = todoListRef.current;
        const phase = todoPhaseRef.current;
        queueHighlights(
          resolveEventHighlight(
            prev,
            event.list,
            event.highlight_item_id,
            event.highlight_item_mode,
          ),
          phase === 'entering',
        );
        setTodoList(event.list);
        return;
      }

      if (event.type !== 'play' || !event.mediaUrl) return;

      if (isAudioPlayEvent(event)) {
        void playAudioClip(event);
        return;
      }

      if (isImagePlayEvent(event)) {
        void playImageClip(event);
        return;
      }

      void playVideoClip(event);
    };

    source.onerror = () => {
      if (mode === 'stage' && source.readyState === EventSource.CLOSED) {
        setStageCategoryError(
          'The stage browser source connection was rejected. Check that the category still exists and reload the source in OBS.',
        );
      }
    };

    return () => {
      source.close();
      detachEndWatch();
    };
  }, [mode, stageCategory, playAudioClip, playImageClip, playVideoClip, showTodoList, startTodoHide, stopAllPlayback, detachEndWatch, queueHighlights, resolveEventHighlight]);

  const handleVideoEnded = () => {
    if (videoLoopsRef.current) return;
    if (fadeOutStartedRef.current || useMinDisplayTimerRef.current) return;
    startFadeOut();
  };

  const handleAudioEnded = () => {
    markTrackedCompleted();
    clearAudio();
  };

  const handleTransitionEnd = (event: React.TransitionEvent<HTMLDivElement>) => {
    if (event.propertyName !== 'opacity') return;
    if (event.currentTarget.classList.contains('is-visible')) return;
    if (!fadeOutStartedRef.current) return;
    finishFadeOut();
  };

  if (mode === 'stage' && stageCategoryError) {
    return (
      <div className="browser-source-stage browser-source-mode-stage">
        <div
          style={{
            maxWidth: 760,
            padding: '24px 28px',
            borderRadius: 10,
            border: '1px solid rgba(248,113,113,0.55)',
            background: 'rgba(20,20,24,0.92)',
            color: '#fecaca',
            fontFamily: 'system-ui, sans-serif',
          }}
        >
          <strong style={{ display: 'block', marginBottom: 8, fontSize: 18 }}>
            Stage category not found
          </strong>
          <span>
            The OBS browser source URL points to category <code>{stageCategoryKey}</code>, which
            does not exist. Fix the <code>category</code> parameter or create that stage category
            in Settings → Layout areas. Playback will not fall back to the default stage.
          </span>
          <span style={{ display: 'block', marginTop: 8, opacity: 0.75 }}>{stageCategoryError}</span>
        </div>
      </div>
    );
  }

  if (mode === 'stage' && !stageCategory) {
    return <div className="browser-source-stage browser-source-mode-stage" />;
  }

  return (
    <div className={`browser-source-stage browser-source-mode-${mode}`}>
      <audio
        ref={audioRef}
        className="browser-source-audio"
        preload="auto"
        onEnded={handleAudioEnded}
      />
      <MotionStageInner
        className={
          videoSlotLayout ? 'browser-source-video-slot' : 'browser-source-media-host'
        }
        style={videoSlotLayout?.slotStyle}
      >
        <div
          ref={mediaFadeTargetRef}
          className={browserSourceMediaFadeClass(visible)}
          style={{
            ['--browser-source-fade-in-duration' as string]: `${activeFade.inMs}ms`,
            ['--browser-source-fade-out-duration' as string]: `${activeFade.outMs}ms`,
            transform: mirrored ? 'scaleX(-1)' : undefined,
          }}
          onTransitionEnd={handleTransitionEnd}
        >
          <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
            <div
              style={
                videoCropStyles
                  ? videoCropStyles.contentStyle
                  : { position: 'absolute', inset: 0, overflow: 'hidden' }
              }
            >
              <video
                ref={videoRef}
                className={'browser-source-video' + (slotFrameReady ? ' is-revealed' : '')}
                playsInline
                preload="auto"
                onEnded={handleVideoEnded}
                hidden={showingImage}
                style={
                  videoCropStyles
                    ? videoCropStyles.videoStyle
                    : videoSlotLayout && slotMediaUrl
                      ? {
                          objectFit: resolveSlotObjectFit(videoSlotLayout, slotMediaUrl),
                          width: '100%',
                          height: '100%',
                        }
                      : videoSlotLayout
                        ? { objectFit: videoSlotLayout.videoObjectFit, width: '100%', height: '100%' }
                        : undefined
                }
              />
            </div>
          </div>
          <img
            ref={imageRef}
            className={'browser-source-image' + (slotFrameReady ? ' is-revealed' : '')}
            alt=""
            hidden={!showingImage}
            style={
              videoSlotLayout && slotMediaUrl
                ? {
                    objectFit: resolveSlotObjectFit(videoSlotLayout, slotMediaUrl),
                    width: '100%',
                    height: '100%',
                  }
                : videoSlotLayout
                  ? { objectFit: videoSlotLayout.videoObjectFit, width: '100%', height: '100%' }
                  : undefined
            }
          />
        </div>
      </MotionStageInner>
      <TodoOverlayLayer
        list={todoList}
        enterList={todoEnterList}
        phase={todoPhase}
        onEnterComplete={completeTodoEnter}
        onExitComplete={hideTodoComplete}
        highlightedItems={highlightedItems}
        onHighlightAnimationEnd={handleHighlightAnimationEnd}
      />
    </div>
  );
}

function MotionStageInner({
  className,
  style,
  children,
  onTransitionEnd,
}: {
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
  onTransitionEnd?: (event: React.TransitionEvent<HTMLDivElement>) => void;
}) {
  return (
    <div className={className} style={style} onTransitionEnd={onTransitionEnd}>
      {children}
    </div>
  );
}
