import { randomBytes } from 'node:crypto';
import type { Database as BetterDatabase } from 'better-sqlite3';
import type { AppPaths } from '../config/paths.js';
import { getDb } from '../db/connection.js';
import { getChatCommandDtoById } from '../db/repositories/chatCommands.js';
import { getClipById } from '../db/repositories/clips.js';
import {
  cancelPaidQueueItemByRedemptionLocalId,
  getPaidQueueRowByBitsRedemptionId,
  getPaidQueueRowById,
  getPaidQueueRowByRedemptionLocalId,
  getPaidQueueRowByToken,
  getPlayingPaidQueueRowForLane,
  insertPaidQueueItem,
  listActivePaidQueueDtos,
  listActivePaidQueueRows,
  listPaidQueueRowsNeedingRedemptionRetry,
  listPlayingPaidQueueRows,
  listQueuedPaidQueueRows,
  listQueuedPaidQueueRowsForLane,
  markPaidQueueCanceled,
  markPaidQueueCompleted,
  markPaidQueueCreditReleased,
  markPaidQueueFailed,
  markPaidQueuePlaying,
  type PaidQueueDto,
  type PaidQueueRow,
} from '../db/repositories/paidPlaybackQueue.js';
import {
  getDefaultStageCategory,
  resolveStageCategoryForClip,
} from '../db/repositories/stageCategories.js';
import {
  getRedemptionById,
  getRewardConfigByExternalId,
  listPendingRedemptions,
  updateRedemption,
} from '../db/repositories/twitchRewards.js';
import { logger } from '../lib/logger.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  browserSourceClientsForEvent,
  browserSourceLaneClientCount,
  onBrowserSourcePresenceChange,
  publishBrowserSourceEvent,
  publishBrowserSourceStopAll,
  publishBrowserSourceStopForEvent,
  publishBrowserSourceStopForLane,
} from './browserSourceHub.js';
import { getPaidLoopClipDurationSeconds } from './chatCommandSettings.js';
import { logChatActivity } from '../db/repositories/chatActivity.js';
import { prepareClipPlayback, playClipById } from './clipPlayback.js';
import { prepareMediaSearchPlayback, playMediaSearchById } from './mediaSearchPlayback.js';
import {
  reserveWildcardCreditForBlockedCommand,
  releaseWildcardCreditReservation,
} from './twitchRewardService.js';
import {
  cancelPendingRedemption,
  defaultTwitchRewardApi,
  fulfillPendingRedemption,
  type TwitchRewardApi,
} from './twitchRewardService.js';
import { TWITCH_REWARD_WORKER_GRACE_MS } from './playbackConstants.js';

export interface LaneInfo {
  laneKey: string;
  stageCategoryId: number;
}

export interface MediaRef {
  source: 'clip' | 'gif';
  clipId?: number | null;
  gifProvider?: string | null;
  gifExternalId?: string | null;
}

export interface PreparedQueuePlayback {
  playEvent: Awaited<ReturnType<typeof prepareMediaSearchPlayback>>['playEvent'];
  maxDisplayDurationSec: number | null;
  expectedDurationMs: number | null;
}

export type ChatPlaybackOutcome =
  | { status: 'played' }
  | { status: 'queued'; queueItemId: number }
  | { status: 'blocked'; reason: string }
  | { status: 'failed'; error: string };

let workerPaths: AppPaths | null = null;
let workerTimer: ReturnType<typeof setInterval> | null = null;
let workerRunning = false;
let workerKickRequested = false;
let unsubscribePresence: (() => void) | null = null;

export function resolveLaneForClip(db: BetterDatabase, clipId: number): LaneInfo {
  const row = getClipById(db, clipId);
  if (row?.clip_type === 'video') {
    const category = resolveStageCategoryForClip(db, row.stage_category_id);
    return { laneKey: category.key, stageCategoryId: category.id };
  }
  const category = getDefaultStageCategory(db);
  return { laneKey: category.key, stageCategoryId: category.id };
}

export function resolveLaneForGif(db: BetterDatabase): LaneInfo {
  const category = getDefaultStageCategory(db);
  return { laneKey: category.key, stageCategoryId: category.id };
}

export function resolveLaneForMedia(db: BetterDatabase, media: MediaRef): LaneInfo {
  if (media.source === 'clip' && media.clipId != null) {
    return resolveLaneForClip(db, media.clipId);
  }
  return resolveLaneForGif(db);
}

export function isLaneLocked(db: BetterDatabase, laneKey: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 AS locked FROM paid_playback_queue
       WHERE lane_key = ? AND status IN ('queued', 'playing')
       LIMIT 1`,
    )
    .get(laneKey) as { locked: number } | undefined;
  return Boolean(row);
}

export function assertLaneNotLocked(db: BetterDatabase, laneKey: string): void {
  if (isLaneLocked(db, laneKey)) {
    throw new HttpError(
      409,
      'Paid queue active — clip not played.',
      'paid_queue_active',
    );
  }
}

export function playClipUnpaid(
  paths: AppPaths,
  db: BetterDatabase,
  clipId: number,
  requestedLayoutAreaId?: number | null,
): ReturnType<typeof playClipById> {
  const lane = resolveLaneForClip(db, clipId);
  assertLaneNotLocked(db, lane.laneKey);
  return playClipById(paths, db, clipId, requestedLayoutAreaId);
}

export async function playMediaSearchUnpaid(
  paths: AppPaths,
  db: BetterDatabase,
  providerRaw: string,
  externalIdRaw: string,
  requestedLayoutAreaId?: number | null,
): ReturnType<typeof playMediaSearchById> {
  const lane = resolveLaneForGif(db);
  assertLaneNotLocked(db, lane.laneKey);
  return playMediaSearchById(paths, db, providerRaw, externalIdRaw, requestedLayoutAreaId);
}

function commandMediaRef(command: {
  clip_id: number | null;
  gif_provider: string | null;
  gif_external_id: string | null;
}): MediaRef | null {
  if (command.clip_id != null) {
    return { source: 'clip', clipId: command.clip_id };
  }
  if (command.gif_provider && command.gif_external_id) {
    return {
      source: 'gif',
      gifProvider: command.gif_provider,
      gifExternalId: command.gif_external_id,
    };
  }
  return null;
}

export async function playChatCommand(
  paths: AppPaths,
  db: BetterDatabase,
  input: {
    commandId: number;
    viewerId?: string | null;
    viewerLogin?: string | null;
    viewerName?: string | null;
  },
): Promise<ChatPlaybackOutcome> {
  const command = getChatCommandDtoById(db, input.commandId);
  if (!command || !command.enabled) return { status: 'blocked', reason: 'disabled' };
  const media = commandMediaRef(command);
  if (!media) return { status: 'blocked', reason: 'media_missing' };
  const lane = resolveLaneForMedia(db, media);
  if (!isLaneLocked(db, lane.laneKey)) {
    try {
      if (media.source === 'clip' && media.clipId != null) {
        playClipById(paths, db, media.clipId);
      } else if (media.source === 'gif' && media.gifProvider && media.gifExternalId) {
        await playMediaSearchById(paths, db, media.gifProvider, media.gifExternalId);
      } else {
        return { status: 'blocked', reason: 'media_missing' };
      }
      return { status: 'played' };
    } catch (err) {
      return {
        status: 'failed',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  if (!input.viewerId) {
    return { status: 'blocked', reason: 'rate_limited' };
  }
  const credit = reserveWildcardCreditForBlockedCommand(db, {
    viewerId: input.viewerId,
    commandId: command.id,
    reason: 'rate_limited',
    mediaTitle: command.media_title,
  });
  if (!credit) return { status: 'blocked', reason: 'not_eligible' };
  try {
    const row = enqueuePaidQueueItem(db, {
      laneKey: lane.laneKey,
      stageCategoryId: lane.stageCategoryId,
      redemptionLocalId: credit.id,
      redemptionId: credit.redemption_id,
      commandId: command.id,
      media,
      mediaTitle: command.media_title,
      viewerId: input.viewerId,
      viewerLogin: input.viewerLogin ?? null,
      viewerName: input.viewerName ?? null,
      cost: credit.cost,
      currency: 'channel_points',
      redeemedAt: credit.redeemed_at,
    });
    kickPaidQueueWorker();
    return { status: 'queued', queueItemId: row.id };
  } catch (err) {
    releaseWildcardCreditReservation(db, credit.redemption_id);
    logger.warn('failed to queue wildcard credit command', err);
    return {
      status: 'failed',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function enqueuePaidQueueItem(
  db: BetterDatabase,
  input: {
    laneKey: string;
    stageCategoryId: number | null;
    redemptionLocalId: number | null;
    redemptionId: string | null;
    commandId: number | null;
    media: MediaRef;
    mediaTitle: string | null;
    viewerId: string | null;
    viewerLogin: string | null;
    viewerName: string | null;
    cost: number;
    currency: 'channel_points' | 'bits';
    redeemedAt: string;
  },
): PaidQueueRow {
  const existing =
    input.redemptionLocalId != null
      ? getPaidQueueRowByRedemptionLocalId(db, input.redemptionLocalId)
      : undefined;
  if (existing) return existing;
  const inserted = insertPaidQueueItem(db, {
    lane_key: input.laneKey,
    stage_category_id: input.stageCategoryId,
    redemption_local_id: input.redemptionLocalId,
    redemption_id: input.redemptionId,
    command_id: input.commandId,
    media_source: input.media.source,
    clip_id: input.media.clipId ?? null,
    gif_provider: input.media.gifProvider ?? null,
    gif_external_id: input.media.gifExternalId ?? null,
    media_title: input.mediaTitle,
    viewer_id: input.viewerId,
    viewer_login: input.viewerLogin,
    viewer_name: input.viewerName,
    cost: input.cost,
    currency: input.currency,
    redeemed_at: input.redeemedAt,
    status: 'queued',
  });
  if (input.redemptionLocalId != null) {
    const redemption = getRedemptionById(db, input.redemptionLocalId);
    if (redemption) {
      updateRedemption(db, redemption.id, { local_status: 'queued', error: null });
    }
  }
  return inserted;
}

export function enqueueSpecificRedemption(
  db: BetterDatabase,
  redemption: {
    id: number;
    redemption_id: string;
    kind: 'command' | 'wildcard';
    command_id: number | null;
    media_title: string | null;
    viewer_id: string;
    viewer_login: string;
    viewer_name: string;
    cost: number;
    redeemed_at: string;
    twitch_status: string;
  },
): PaidQueueRow | null {
  if (
    redemption.kind !== 'command' ||
    redemption.command_id == null ||
    (redemption.twitch_status !== 'UNFULFILLED' &&
      redemption.twitch_status !== 'FULFILLED')
  ) {
    return null;
  }
  const existing = getPaidQueueRowByRedemptionLocalId(db, redemption.id);
  if (existing) return existing;
  const command = getChatCommandDtoById(db, redemption.command_id);
  if (!command || !command.enabled) return null;
  const media = commandMediaRef(command);
  if (!media) return null;
  const lane = resolveLaneForMedia(db, media);
  const row = enqueuePaidQueueItem(db, {
    laneKey: lane.laneKey,
    stageCategoryId: lane.stageCategoryId,
    redemptionLocalId: redemption.id,
    redemptionId: redemption.redemption_id,
    commandId: command.id,
    media,
    mediaTitle: command.media_title,
    viewerId: redemption.viewer_id,
    viewerLogin: redemption.viewer_login,
    viewerName: redemption.viewer_name,
    cost: redemption.cost,
    currency: 'channel_points',
    redeemedAt: redemption.redeemed_at,
  });
  kickPaidQueueWorker();
  return row;
}

export function enqueueBitsPowerUpRedemption(
  db: BetterDatabase,
  event: {
    id: string;
    user_id: string;
    user_login: string;
    user_name: string;
    redeemed_at: string;
    custom_power_up: { id: string; title: string; bits: number };
  },
): PaidQueueRow | null {
  const config = getRewardConfigByExternalId(
    db,
    event.custom_power_up.id,
    'bits',
  );
  if (!config) return null;
  const existing = getPaidQueueRowByBitsRedemptionId(db, event.id);
  if (existing) return existing;
  const command =
    config.command_id != null ? getChatCommandDtoById(db, config.command_id) : undefined;
  if (!command || !command.enabled) {
    logChatActivity(db, {
      category: 'reward',
      status: 'failed',
      viewerName: event.user_name ?? event.user_login ?? null,
      mediaTitle: command?.media_title ?? null,
      detail: `Bits Power-up ${config.title} not fulfilled: command disabled or missing; Bits are not refunded.`,
    });
    return null;
  }
  const media = commandMediaRef(command);
  if (!media) return null;
  const lane = resolveLaneForMedia(db, media);
  const row = insertPaidQueueItem(db, {
    lane_key: lane.laneKey,
    stage_category_id: lane.stageCategoryId,
    redemption_local_id: null,
    redemption_id: event.id,
    command_id: command.id,
    media_source: media.source,
    clip_id: media.clipId ?? null,
    gif_provider: media.gifProvider ?? null,
    gif_external_id: media.gifExternalId ?? null,
    media_title: command.media_title,
    viewer_id: event.user_id,
    viewer_login: event.user_login,
    viewer_name: event.user_name,
    cost: event.custom_power_up.bits,
    currency: 'bits',
    redeemed_at: event.redeemed_at,
    status: 'queued',
  });
  logChatActivity(db, {
    category: 'reward',
    status: 'queued',
    viewerName: event.user_name ?? event.user_login ?? null,
    mediaTitle: command.media_title,
    detail: `Bits Power-up ${event.custom_power_up.title} (${event.custom_power_up.bits} Bits)`,
  });
  kickPaidQueueWorker();
  return row;
}

export function enqueuePendingSpecificRedemptions(db: BetterDatabase): number {
  let added = 0;
  for (const redemption of listPendingRedemptions(db)) {
    if (redemption.kind !== 'command' || redemption.command_id == null) continue;
    if (getPaidQueueRowByRedemptionLocalId(db, redemption.id)) continue;
    const row = enqueueSpecificRedemption(db, redemption);
    if (row) added += 1;
  }
  if (added > 0) kickPaidQueueWorker();
  return added;
}

async function prepareQueueItemPlayback(
  paths: AppPaths,
  db: BetterDatabase,
  item: PaidQueueRow,
): Promise<PreparedQueuePlayback> {
  if (item.media_source === 'clip') {
    if (item.clip_id == null) {
      throw new HttpError(404, 'Queued clip is missing.', 'clip_not_found');
    }
    const prepared = prepareClipPlayback(paths, db, item.clip_id);
    const isLoop = prepared.playEvent.loop === true;
    if (isLoop) {
      const maxDisplayDurationSec = getPaidLoopClipDurationSeconds(db);
      return {
        playEvent: prepared.playEvent,
        maxDisplayDurationSec,
        expectedDurationMs: maxDisplayDurationSec * 1000,
      };
    }
    return {
      playEvent: prepared.playEvent,
      maxDisplayDurationSec: null,
      expectedDurationMs: prepared.durationMs,
    };
  }
  if (!item.gif_provider || !item.gif_external_id) {
    throw new HttpError(404, 'Queued GIF is missing.', 'media_cache_not_found');
  }
  const prepared = await prepareMediaSearchPlayback(
    paths,
    db,
    item.gif_provider,
    item.gif_external_id,
  );
  return {
    playEvent: prepared.playEvent,
    maxDisplayDurationSec: null,
    expectedDurationMs: prepared.expectedDurationMs,
  };
}

function computeWatchdogMs(
  expectedDurationMs: number | null,
  playEvent: PreparedQueuePlayback['playEvent'],
): number {
  const fade = playEvent.fadeOutMs ?? 0;
  if (expectedDurationMs != null && expectedDurationMs > 0) {
    return expectedDurationMs + fade + TWITCH_REWARD_WORKER_GRACE_MS;
  }
  return 180_000 + fade;
}

async function cancelRedemptionForQueueItem(
  db: BetterDatabase,
  item: PaidQueueRow,
  api: TwitchRewardApi,
  reason: string,
): Promise<void> {
  if (item.redemption_local_id == null) return;
  const redemption = getRedemptionById(db, item.redemption_local_id);
  if (!redemption) return;
  if (item.currency !== 'channel_points') return;
  if (redemption.twitch_status === 'FULFILLED') {
    updateRedemption(db, redemption.id, {
      local_status: 'failed',
      error: `${reason} (redemption already fulfilled; no refund)`,
    });
    return;
  }
  if (redemption.twitch_status !== 'UNFULFILLED') return;
  try {
    await cancelPendingRedemption(db, redemption.id, api);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    updateRedemption(db, redemption.id, {
      local_status: 'failed',
      error: message,
    });
    logger.warn(`failed to cancel redemption for queue item ${item.id}: ${message}`);
  }
  void reason;
}

async function fulfillRedemptionForQueueItem(
  db: BetterDatabase,
  item: PaidQueueRow,
  api: TwitchRewardApi,
): Promise<void> {
  if (item.redemption_local_id == null) return;
  const redemption = getRedemptionById(db, item.redemption_local_id);
  if (!redemption || redemption.twitch_status !== 'UNFULFILLED') return;
  if (item.currency !== 'channel_points') return;
  try {
    await fulfillPendingRedemption(db, redemption.id, api);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    updateRedemption(db, redemption.id, {
      local_status: 'failed',
      error: message,
    });
    logger.warn(`failed to fulfill redemption for queue item ${item.id}: ${message}`);
  }
}

async function failQueueItem(
  db: BetterDatabase,
  item: PaidQueueRow,
  error: string,
  api: TwitchRewardApi,
  options?: { beforeDispatch?: boolean },
): Promise<void> {
  const wasStarted = Boolean(item.started_at);
  markPaidQueueFailed(db, item.id, error);
  logChatActivity(db, {
    category: 'queue',
    status: 'failed',
    viewerName: item.viewer_name ?? item.viewer_login ?? null,
    mediaTitle: item.media_title ?? null,
    detail: error,
  });
  if (item.redemption_local_id != null) {
    const redemption = getRedemptionById(db, item.redemption_local_id);
    if (
      options?.beforeDispatch &&
      !wasStarted &&
      redemption?.twitch_status === 'UNFULFILLED' &&
      redemption.kind === 'wildcard' &&
      item.currency === 'channel_points'
    ) {
      releaseWildcardCreditReservation(db, redemption.redemption_id);
      markPaidQueueCreditReleased(db, item.id);
    } else {
      await cancelRedemptionForQueueItem(db, item, api, error);
    }
  }
  publishBrowserSourceStopForLane(item.lane_key);
  kickPaidQueueWorker();
}

export async function processPaidQueue(
  paths: AppPaths,
  api: TwitchRewardApi = defaultTwitchRewardApi,
  now: number = Date.now(),
): Promise<{ dispatched: number; failed: number }> {
  const db = getDb(paths.databaseFile);
  let dispatched = 0;
  let failed = 0;

  for (const playing of listPlayingPaidQueueRows(db)) {
    if (playing.watchdog_at != null && now > playing.watchdog_at) {
      await failQueueItem(db, playing, 'Playback timed out.', api);
      failed += 1;
      continue;
    }
    if (browserSourceLaneClientCount(playing.lane_key) === 0) {
      await failQueueItem(db, playing, 'Browser source disconnected.', api);
      failed += 1;
    }
  }

  const queued = listQueuedPaidQueueRows(db);
  for (const item of queued) {
    const fresh = getPaidQueueRowById(db, item.id);
    if (!fresh || fresh.status !== 'queued') continue;
    if (getPlayingPaidQueueRowForLane(db, fresh.lane_key)) continue;
    let prepared: PreparedQueuePlayback;
    try {
      prepared = await prepareQueueItemPlayback(paths, db, fresh);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await failQueueItem(db, fresh, message, api, { beforeDispatch: true });
      failed += 1;
      continue;
    }
    if (browserSourceClientsForEvent(prepared.playEvent) === 0) {
      continue;
    }

    const token = randomBytes(32).toString('hex');
    const expectedDurationMs =
      prepared.maxDisplayDurationSec != null
        ? prepared.maxDisplayDurationSec * 1000
        : prepared.expectedDurationMs;
    const watchdogAt = now + computeWatchdogMs(expectedDurationMs, prepared.playEvent);
    markPaidQueuePlaying(db, fresh.id, {
      playbackToken: token,
      startedAt: new Date(now).toISOString(),
      maxDisplayDurationSec: prepared.maxDisplayDurationSec,
      expectedDurationMs,
      watchdogAt,
    });
    const redemption =
      fresh.redemption_local_id != null
        ? getRedemptionById(db, fresh.redemption_local_id)
        : undefined;
    if (redemption) {
      updateRedemption(db, redemption.id, { local_status: 'playing', error: null });
    }
    const playEvent = {
      ...prepared.playEvent,
      playbackToken: token,
      queueItemId: fresh.id,
      ...(prepared.maxDisplayDurationSec != null
        ? { maxDisplayDurationSec: prepared.maxDisplayDurationSec }
        : {}),
    };
    publishBrowserSourceStopForEvent(playEvent);
    publishBrowserSourceEvent(playEvent);
    logChatActivity(db, {
      category: 'queue',
      status: 'playing',
      viewerName: fresh.viewer_name ?? fresh.viewer_login ?? null,
      mediaTitle: fresh.media_title ?? null,
      detail: `lane ${fresh.lane_key}`,
    });
    dispatched += 1;
  }

  return { dispatched, failed };
}

async function runWorkerLoop(paths: AppPaths): Promise<void> {
  if (workerRunning) {
    workerKickRequested = true;
    return;
  }
  workerRunning = true;
  try {
    do {
      workerKickRequested = false;
      try {
        await processPaidQueue(paths);
      } catch (err) {
        logger.warn('paid queue worker failed', err);
      }
    } while (workerKickRequested && workerPaths === paths);
  } finally {
    workerRunning = false;
  }
}

export function kickPaidQueueWorker(): void {
  if (!workerPaths) return;
  void runWorkerLoop(workerPaths);
}

export function startPaidQueueWorker(paths: AppPaths): void {
  workerPaths = paths;
  if (workerTimer) clearInterval(workerTimer);
  workerTimer = setInterval(() => void runWorkerLoop(paths), 1000);
  unsubscribePresence?.();
  unsubscribePresence = onBrowserSourcePresenceChange(() => {
    void runWorkerLoop(paths);
  });
  void runWorkerLoop(paths);
}

export function stopPaidQueueWorker(): void {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
  unsubscribePresence?.();
  unsubscribePresence = null;
  workerPaths = null;
  workerKickRequested = false;
}

export async function ackPaidPlayback(
  db: BetterDatabase,
  token: string,
  phase: 'started' | 'completed' | 'failed',
  api: TwitchRewardApi = defaultTwitchRewardApi,
): Promise<{ item: PaidQueueDto | null; status: string }> {
  const row = getPaidQueueRowByToken(db, token);
  if (!row) {
    throw new HttpError(404, 'Playback item not found.', 'playback_token_not_found');
  }
  if (phase === 'started') {
    return { item: null, status: row.status };
  }
  if (phase === 'completed') {
    if (row.status === 'completed') {
      return { item: null, status: 'completed' };
    }
    if (row.status !== 'playing') {
      return { item: null, status: row.status };
    }
    markPaidQueueCompleted(db, row.id);
    logChatActivity(db, {
      category: 'queue',
      status: 'completed',
      viewerName: row.viewer_name ?? row.viewer_login ?? null,
      mediaTitle: row.media_title ?? null,
    });
    const redemption =
      row.redemption_local_id != null
        ? getRedemptionById(db, row.redemption_local_id)
        : undefined;
    if (redemption) {
      updateRedemption(db, redemption.id, { local_status: 'completed', error: null });
    }
    kickPaidQueueWorker();
    await fulfillRedemptionForQueueItem(db, row, api);
    return { item: null, status: 'completed' };
  }

  if (row.status === 'playing' || row.status === 'queued') {
    await failQueueItem(db, row, 'Browser source reported a playback failure.', api);
  }
  return { item: null, status: 'failed' };
}

export async function cancelPaidQueueItem(
  db: BetterDatabase,
  id: number,
  reason = 'Canceled by streamer',
  api: TwitchRewardApi = defaultTwitchRewardApi,
): Promise<PaidQueueDto> {
  const row = getPaidQueueRowById(db, id);
  if (!row) throw new HttpError(404, 'Queue item not found.', 'paid_queue_item_not_found');
  if (row.status !== 'queued' && row.status !== 'playing') {
    throw new HttpError(409, 'Queue item is no longer active.', 'paid_queue_item_not_active');
  }
  markPaidQueueCanceled(db, id, reason);
  logChatActivity(db, {
    category: 'queue',
    status: 'canceled',
    viewerName: row.viewer_name ?? row.viewer_login ?? null,
    mediaTitle: row.media_title ?? null,
    detail: reason,
  });
  if (row.started_at) publishBrowserSourceStopForLane(row.lane_key);
  if (row.redemption_local_id != null) {
    const redemption = getRedemptionById(db, row.redemption_local_id);
    if (redemption && redemption.twitch_status === 'UNFULFILLED' && row.currency === 'channel_points') {
      try {
        await cancelPendingRedemption(db, redemption.id, api);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        updateRedemption(db, redemption.id, { local_status: 'failed', error: message });
        kickPaidQueueWorker();
        throw err;
      }
    }
  }
  kickPaidQueueWorker();
  return listActivePaidQueueDtos(db).find((item) => item.id === id) ?? {
    id: row.id,
    lane_key: row.lane_key,
    stage_category_id: row.stage_category_id,
    redemption_local_id: row.redemption_local_id,
    redemption_id: row.redemption_id,
    command_id: row.command_id,
    media_source: row.media_source,
    clip_id: row.clip_id,
    gif_provider: row.gif_provider,
    gif_external_id: row.gif_external_id,
    media_title: row.media_title,
    viewer_id: row.viewer_id,
    viewer_login: row.viewer_login,
    viewer_name: row.viewer_name,
    cost: row.cost,
    currency: row.currency,
    status: 'canceled',
    redeemed_at: row.redeemed_at,
    enqueued_at: row.enqueued_at,
    started_at: row.started_at,
    completed_at: row.completed_at,
    canceled_at: new Date().toISOString(),
    max_display_duration_sec: row.max_display_duration_sec,
    error: reason,
    position: null,
  };
}

export async function stopAllPlaybackCoordinated(
  paths: AppPaths,
  db: BetterDatabase,
  confirmPaid: boolean,
  api: TwitchRewardApi = defaultTwitchRewardApi,
): Promise<{
  status: 'stopped';
  canceled_paid_items: number;
  warnings: string[];
}> {
  const active = listActivePaidQueueRows(db);
  if (active.length > 0 && !confirmPaid) {
    throw new HttpError(
      409,
      'Paid queue active. Confirm Stop all to cancel paid items and refund eligible Channel Points.',
      'paid_queue_active',
    );
  }
  let canceledPaidItems = 0;
  const warnings: string[] = [];
  for (const item of active) {
    markPaidQueueCanceled(db, item.id, 'Stopped by streamer');
    canceledPaidItems += 1;
    if (item.currency === 'bits') {
      warnings.push('Bits Power-ups are not refunded.');
      continue;
    }
    if (item.redemption_local_id != null) {
      const redemption = getRedemptionById(db, item.redemption_local_id);
      if (redemption && redemption.twitch_status === 'UNFULFILLED') {
        try {
          await cancelPendingRedemption(db, redemption.id, api);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          updateRedemption(db, redemption.id, { local_status: 'failed', error: message });
          warnings.push(message);
        }
      }
    }
  }
  publishBrowserSourceStopAll();
  kickPaidQueueWorker();
  return {
    status: 'stopped',
    canceled_paid_items: canceledPaidItems,
    warnings,
  };
}

export async function reconcileQueueRedemptionStatuses(
  db: BetterDatabase,
  api: TwitchRewardApi = defaultTwitchRewardApi,
): Promise<void> {
  for (const item of listPaidQueueRowsNeedingRedemptionRetry(db)) {
    if (item.redemption_local_id == null) continue;
    const redemption = getRedemptionById(db, item.redemption_local_id);
    if (!redemption || redemption.twitch_status !== 'UNFULFILLED') continue;
    if (item.status === 'completed') {
      try {
        await fulfillPendingRedemption(db, redemption.id, api);
      } catch (err) {
        updateRedemption(db, redemption.id, {
          local_status: 'failed',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    } else if (item.status === 'failed' || item.status === 'canceled') {
      try {
        await cancelPendingRedemption(db, redemption.id, api);
      } catch (err) {
        updateRedemption(db, redemption.id, {
          local_status: 'failed',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }
}

export function getQueueState(db: BetterDatabase): {
  items: PaidQueueDto[];
  active_count: number;
} {
  const items = listActivePaidQueueDtos(db);
  return { items, active_count: items.length };
}

export function cancelQueuedItemsForRedemptionLocalId(
  db: BetterDatabase,
  redemptionLocalId: number,
  reason: string,
): PaidQueueRow | null {
  return cancelPaidQueueItemByRedemptionLocalId(db, redemptionLocalId, reason);
}

export function laneQueueItems(db: BetterDatabase, laneKey: string): PaidQueueRow[] {
  return listQueuedPaidQueueRowsForLane(db, laneKey);
}


