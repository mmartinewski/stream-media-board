import type { Response } from 'express';
import {
  browserSourceModeAcceptsClip,
  parseBrowserSourceMode,
  type BrowserSourceMode,
  type VideoOrientation,
} from './videoOrientation.js';

import type { LayoutAreaDto } from './layoutAreaTypes.js';
import { DEFAULT_STAGE_CATEGORY_KEY } from './stageCategoryTypes.js';
import type { TodoListOverlayDto } from './todoListTypes.js';
import type { VideoCropRect } from './videoCrop.js';

export interface BrowserSourcePlayEvent {
  type: 'play';
  mediaUrl: string;
  mediaKind?: 'audio' | 'video' | 'image';
  volume?: number;
  playbackVolume?: number;
  width?: number;
  height?: number;
  orientation?: VideoOrientation;
  stageCategoryId?: number;
  stageCategoryKey?: string;
  fadeInMs?: number;
  fadeOutMs?: number;
  mirror?: boolean;
  /** Repeat the clip until an explicit stop or another clip replaces it. */
  loop?: boolean;
  layoutArea?: LayoutAreaDto;
  /** Optional display-area crop; omitted for uncropped clips and non-video events. */
  videoCrop?: VideoCropRect;
  displayDurationSec?: number;
  minimumDisplaySec?: number;
  /** Present only for paid queue playback; browser source acknowledges via token. */
  playbackToken?: string;
  queueItemId?: number;
  /** Paid looping clip duration; browser source stops loop, fades and acknowledges. */
  maxDisplayDurationSec?: number;
}

export interface BrowserSourceStopEvent {
  type: 'stop';
}

export interface BrowserSourceCueEvent {
  type: 'cue';
  mediaKind?: 'audio' | 'video' | 'image';
  mediaUrl?: string;
  test?: boolean;
}

export interface BrowserSourceCueConfigEvent {
  type: 'cue_config';
  volume: number;
  soundUrl: string;
  customSoundName: string | null;
}

export interface BrowserSourceTodoShowEvent {
  type: 'todo_show';
  list: TodoListOverlayDto;
  highlight_item_id?: number;
  highlight_item_mode?: 'check' | 'uncheck';
}

export interface BrowserSourceTodoHideEvent {
  type: 'todo_hide';
}

export interface BrowserSourceTodoSyncEvent {
  type: 'todo_sync';
  list: TodoListOverlayDto;
  highlight_item_id?: number;
  highlight_item_mode?: 'check' | 'uncheck';
}

export type BrowserSourceSseEvent =
  | BrowserSourcePlayEvent
  | BrowserSourceStopEvent
  | BrowserSourceCueEvent
  | BrowserSourceCueConfigEvent
  | BrowserSourceTodoShowEvent
  | BrowserSourceTodoHideEvent
  | BrowserSourceTodoSyncEvent;

interface SseClient {
  id: number;
  mode: BrowserSourceMode;
  /** Only set for mode=stage: the stage category this browser source renders. */
  stageCategoryKey: string | null;
  res: Response;
}

let nextClientId = 1;
const clients = new Map<number, SseClient>();
const presenceListeners = new Set<() => void>();
type TodoDisplayMode = 'panel' | 'item-preview';

export function onBrowserSourcePresenceChange(listener: () => void): () => void {
  presenceListeners.add(listener);
  return () => presenceListeners.delete(listener);
}

function notifyPresenceChange(): void {
  for (const listener of presenceListeners) {
    try {
      listener();
    } catch {
      /* consumers handle their own errors */
    }
  }
}

function clientMatchesLane(client: SseClient, laneKey: string): boolean {
  if (client.mode === 'cue') return false;
  if (client.mode === 'stage') {
    return (client.stageCategoryKey ?? DEFAULT_STAGE_CATEGORY_KEY) === laneKey;
  }
  return laneKey === DEFAULT_STAGE_CATEGORY_KEY;
}

let activeTodoListId: number | null = null;
let activeTodoListSnapshot: TodoListOverlayDto | null = null;
let todoDisplayMode: TodoDisplayMode | null = null;
let todoDisplayTimer: ReturnType<typeof setTimeout> | null = null;

function clearTodoDisplayTimer(): void {
  if (todoDisplayTimer) {
    clearTimeout(todoDisplayTimer);
    todoDisplayTimer = null;
  }
}

function resolveTodoDisplaySeconds(
  list: TodoListOverlayDto,
  mode: TodoDisplayMode,
): number | null {
  if (mode === 'item-preview') {
    return list.auto_show_display_seconds > 0 ? list.auto_show_display_seconds : 5;
  }
  return list.max_display_seconds;
}

function scheduleTodoDisplayTimer(list: TodoListOverlayDto, mode: TodoDisplayMode): void {
  clearTodoDisplayTimer();
  const sec = resolveTodoDisplaySeconds(list, mode);
  if (sec == null || sec <= 0) return;
  const listId = list.id;
  todoDisplayTimer = setTimeout(() => {
    todoDisplayTimer = null;
    if (activeTodoListId === listId) {
      publishBrowserSourceTodoHide();
    }
  }, sec * 1000);
}

export function browserSourceModeAcceptsTodo(mode: BrowserSourceMode): boolean {
  return mode === 'stage' || mode === 'universal';
}

function clientAcceptsTodo(client: SseClient): boolean {
  if (client.mode === 'universal') return true;
  return (
    client.mode === 'stage' &&
    (client.stageCategoryKey ?? DEFAULT_STAGE_CATEGORY_KEY) === DEFAULT_STAGE_CATEGORY_KEY
  );
}

/** A category stage only receives video clips bound to that category. */
function clientAcceptsPlayEvent(client: SseClient, event: BrowserSourcePlayEvent): boolean {
  if (client.mode === 'stage') {
    const clientCategory = client.stageCategoryKey ?? DEFAULT_STAGE_CATEGORY_KEY;
    if (event.mediaKind === 'video') {
      return clientCategory === (event.stageCategoryKey ?? DEFAULT_STAGE_CATEGORY_KEY);
    }
    // Audio, images and legacy ad-hoc plays stay on the default stage.
    return clientCategory === DEFAULT_STAGE_CATEGORY_KEY;
  }

  // Non-default categories are exclusive to their own stage browser source.
  // Legacy universal/landscape/portrait sources must never receive them.
  const eventCategory = event.stageCategoryKey ?? DEFAULT_STAGE_CATEGORY_KEY;
  if (event.mediaKind === 'video' && eventCategory !== DEFAULT_STAGE_CATEGORY_KEY) {
    return false;
  }
  return browserSourceModeAcceptsClip(client.mode, event.orientation, event.mediaKind);
}

export function getActiveTodoListId(): number | null {
  return activeTodoListId;
}

export function setActiveTodoListId(id: number | null): void {
  activeTodoListId = id;
}

export function subscribeBrowserSource(
  res: Response,
  modeRaw: unknown,
  stageCategoryKeyRaw?: unknown,
): void {
  const mode = parseBrowserSourceMode(modeRaw);
  const id = nextClientId++;
  const stageCategoryKey =
    mode === 'stage'
      ? typeof stageCategoryKeyRaw === 'string' && stageCategoryKeyRaw.trim()
        ? stageCategoryKeyRaw.trim()
        : DEFAULT_STAGE_CATEGORY_KEY
      : null;
  const client: SseClient = { id, mode, stageCategoryKey, res };
  clients.set(id, client);

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
    Connection: 'keep-alive',
  });
  res.write(': connected\n\n');

  if (activeTodoListSnapshot && clientAcceptsTodo(client)) {
    const replay = JSON.stringify({
      type: 'todo_show',
      list: activeTodoListSnapshot,
    } satisfies BrowserSourceTodoShowEvent);
    res.write(`data: ${replay}\n\n`);
  }
  notifyPresenceChange();

  const heartbeat = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, 25_000);

  res.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(id);
    notifyPresenceChange();
  });
}

function writeToTodoClients(payload: string): void {
  for (const client of clients.values()) {
    if (!clientAcceptsTodo(client)) continue;
    client.res.write(`data: ${payload}\n\n`);
  }
}

export function publishBrowserSourceStopForLane(laneKey: string): void {
  const payload = JSON.stringify({ type: 'stop' } satisfies BrowserSourceStopEvent);
  for (const client of clients.values()) {
    if (!clientMatchesLane(client, laneKey)) continue;
    client.res.write(`data: ${payload}\n\n`);
  }
}

export function browserSourceLaneClientCount(laneKey: string): number {
  let count = 0;
  for (const client of clients.values()) {
    if (clientMatchesLane(client, laneKey)) count += 1;
  }
  return count;
}

export function publishBrowserSourceStopAll(): void {
  const payload = JSON.stringify({ type: 'stop' } satisfies BrowserSourceStopEvent);
  for (const client of clients.values()) {
    if (client.mode === 'cue') continue;
    client.res.write(`data: ${payload}\n\n`);
  }
}

/** Stop only the surfaces that would receive this play event. */
export function publishBrowserSourceStopForEvent(event: BrowserSourcePlayEvent): void {
  const payload = JSON.stringify({ type: 'stop' } satisfies BrowserSourceStopEvent);
  for (const client of clients.values()) {
    if (!clientAcceptsPlayEvent(client, event)) continue;
    client.res.write(`data: ${payload}\n\n`);
  }
}

export function isCueMediaEvent(event: BrowserSourcePlayEvent): boolean {
  if (event.mediaKind === 'video' || event.mediaKind === 'image') return true;
  if (event.mediaKind === 'audio') return false;
  return !/\/audio(?:\?|$)/i.test(event.mediaUrl);
}

export function publishBrowserSourceCueConfig(
  config: Omit<BrowserSourceCueConfigEvent, 'type'>,
): void {
  const payload = JSON.stringify({
    type: 'cue_config',
    volume: config.volume,
    soundUrl: config.soundUrl,
    customSoundName: config.customSoundName,
  } satisfies BrowserSourceCueConfigEvent);
  for (const client of clients.values()) {
    if (client.mode !== 'cue') continue;
    client.res.write(`data: ${payload}\n\n`);
  }
}

export function publishBrowserSourceCueTest(): number {
  const payload = JSON.stringify({
    type: 'cue',
    test: true,
  } satisfies BrowserSourceCueEvent);
  let count = 0;
  for (const client of clients.values()) {
    if (client.mode !== 'cue') continue;
    client.res.write(`data: ${payload}\n\n`);
    count += 1;
  }
  return count;
}

export function publishBrowserSourceEvent(event: BrowserSourcePlayEvent): void {
  const payload = JSON.stringify(event);
  const cuePayload = isCueMediaEvent(event)
    ? JSON.stringify({
        type: 'cue',
        mediaKind: event.mediaKind,
        mediaUrl: event.mediaUrl,
      } satisfies BrowserSourceCueEvent)
    : null;
  for (const client of clients.values()) {
    if (client.mode === 'cue') {
      if (cuePayload) client.res.write(`data: ${cuePayload}\n\n`);
      continue;
    }
    if (!clientAcceptsPlayEvent(client, event)) continue;
    client.res.write(`data: ${payload}\n\n`);
  }
}

export function publishBrowserSourceTodoShow(
  list: TodoListOverlayDto,
  highlightItemId?: number,
  highlightItemMode?: 'check' | 'uncheck',
  displayMode: TodoDisplayMode = 'panel',
): void {
  activeTodoListId = list.id;
  activeTodoListSnapshot = list;
  todoDisplayMode = displayMode;
  const payload = JSON.stringify({
    type: 'todo_show',
    list,
    ...(highlightItemId != null ? { highlight_item_id: highlightItemId } : {}),
    ...(highlightItemMode != null ? { highlight_item_mode: highlightItemMode } : {}),
  } satisfies BrowserSourceTodoShowEvent);
  writeToTodoClients(payload);
  scheduleTodoDisplayTimer(list, displayMode);
}

export function isTodoItemPreviewActive(): boolean {
  return todoDisplayMode === 'item-preview';
}

export function publishBrowserSourceTodoHide(): void {
  clearTodoDisplayTimer();
  activeTodoListId = null;
  activeTodoListSnapshot = null;
  todoDisplayMode = null;
  const payload = JSON.stringify({ type: 'todo_hide' } satisfies BrowserSourceTodoHideEvent);
  writeToTodoClients(payload);
}

export function publishBrowserSourceTodoSync(
  list: TodoListOverlayDto,
  highlightItemId?: number,
  highlightItemMode?: 'check' | 'uncheck',
  options?: { itemToggle?: boolean },
): void {
  if (activeTodoListId !== list.id) return;
  if (todoDisplayMode === 'item-preview' && !options?.itemToggle) {
    // Never replace a group/item preview with the full checklist mid-preview.
    return;
  }

  activeTodoListSnapshot = list;
  const payload = JSON.stringify({
    type: 'todo_sync',
    list,
    ...(highlightItemId != null ? { highlight_item_id: highlightItemId } : {}),
    ...(highlightItemMode != null ? { highlight_item_mode: highlightItemMode } : {}),
  } satisfies BrowserSourceTodoSyncEvent);
  writeToTodoClients(payload);

  if (todoDisplayMode === 'item-preview') {
    // A new item toggle replaces the preview content and restarts its timer.
    scheduleTodoDisplayTimer(list, 'item-preview');
    return;
  }
  todoDisplayMode = 'panel';
  scheduleTodoDisplayTimer(list, 'panel');
}

export function browserSourceClientsForEvent(event: BrowserSourcePlayEvent): number {
  let count = 0;
  for (const client of clients.values()) {
    if (clientAcceptsPlayEvent(client, event)) count += 1;
  }
  return count;
}

export function browserSourceStageClientCounts(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const client of clients.values()) {
    if (client.mode !== 'stage') continue;
    const key = client.stageCategoryKey ?? DEFAULT_STAGE_CATEGORY_KEY;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

export function browserSourceClientCount(): number {
  return clients.size;
}

export function browserSourceClientCountByMode(): Record<BrowserSourceMode, number> {
  const counts: Record<BrowserSourceMode, number> = {
    universal: 0,
    audio: 0,
    landscape: 0,
    portrait: 0,
    stage: 0,
    cue: 0,
  };
  for (const client of clients.values()) {
    counts[client.mode] += 1;
  }
  return counts;
}
