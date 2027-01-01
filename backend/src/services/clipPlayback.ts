import { existsSync } from 'node:fs';
import type { Database as BetterDatabase } from 'better-sqlite3';
import type { AppPaths } from '../config/paths.js';
import { getClipById, type ClipRow } from '../db/repositories/clips.js';
import { getPlaybackVolume } from '../db/repositories/settings.js';
import { resolveStageCategoryForClip } from '../db/repositories/stageCategories.js';
import { assertBinaries } from '../lib/binaries.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  browserSourceClientsForEvent,
  publishBrowserSourceEvent,
  publishBrowserSourceStopForEvent,
  type BrowserSourcePlayEvent,
} from './browserSourceHub.js';
import { resolveLayoutAreaForClip } from './layoutAreaResolve.js';
import { resolveStoredMediaPath } from './storedMediaPaths.js';
import { resolveClipVideoOrientation } from './videoOrientation.js';
import { parseVideoCropMeta } from './videoCrop.js';

export interface ClipPlaybackResult {
  status: 'playing';
  playback: 'browser_source';
  connected_clients: number;
  clip_id: number;
  clip_type: 'audio' | 'video';
  stage_category_key?: string;
  stage_category_name?: string;
}

export interface PreparedClipPlayback {
  playEvent: BrowserSourcePlayEvent;
  row: ClipRow;
  stageCategory: ReturnType<typeof resolveStageCategoryForClip> | null;
  durationMs: number | null;
}

function clipDurationMs(row: ClipRow): number | null {
  const start = Number(row.start_time.split(':').reduce((acc, part) => acc * 60 + Number(part), 0));
  const end = Number(row.end_time.split(':').reduce((acc, part) => acc * 60 + Number(part), 0));
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return Math.round((end - start) * 1000);
}

export function prepareClipPlayback(
  paths: AppPaths,
  db: BetterDatabase,
  clipId: number,
  requestedLayoutAreaId?: number | null,
): PreparedClipPlayback {
  assertBinaries(paths);
  const row = getClipById(db, clipId);
  if (!row) {
    throw new HttpError(404, 'Clip not found.', 'clip_not_found');
  }

  const playbackVolume = getPlaybackVolume(db);
  let playEvent: BrowserSourcePlayEvent;
  let stageCategory: ReturnType<typeof resolveStageCategoryForClip> | null = null;

  if (row.clip_type === 'video') {
    const videoPath = row.video_path ? resolveStoredMediaPath(paths, row.video_path) : '';
    if (!videoPath || !existsSync(videoPath)) {
      throw new HttpError(404, 'Video file not found.', 'video_missing');
    }
    stageCategory = resolveStageCategoryForClip(db, row.stage_category_id);
    const layoutArea = resolveLayoutAreaForClip(db, row, requestedLayoutAreaId ?? null);
    const videoCrop = parseVideoCropMeta(row.video_crop_meta);
    playEvent = {
      type: 'play',
      mediaKind: 'video',
      mediaUrl: `/api/clips/${clipId}/video`,
      volume: row.volume,
      playbackVolume,
      width: row.video_width ?? undefined,
      height: row.video_height ?? undefined,
      orientation: resolveClipVideoOrientation(
        row.video_orientation,
        row.video_width,
        row.video_height,
      ),
      stageCategoryId: stageCategory.id,
      stageCategoryKey: stageCategory.key,
      fadeInMs: stageCategory.fade_in_ms,
      fadeOutMs: stageCategory.fade_out_ms,
      mirror: row.mirror === 1,
      loop: row.loop === 1,
      layoutArea,
      videoCrop: videoCrop ?? undefined,
    };
  } else {
    const audioPath = resolveStoredMediaPath(paths, row.audio_path);
    if (!existsSync(audioPath)) {
      throw new HttpError(404, 'Audio file not found.', 'audio_missing');
    }
    playEvent = {
      type: 'play',
      mediaKind: 'audio',
      mediaUrl: `/api/clips/${clipId}/audio`,
      volume: row.volume,
      playbackVolume,
    };
  }

  return { playEvent, row, stageCategory, durationMs: clipDurationMs(row) };
}

export function playClipById(
  paths: AppPaths,
  db: BetterDatabase,
  clipId: number,
  requestedLayoutAreaId?: number | null,
): ClipPlaybackResult {
  const prepared = prepareClipPlayback(paths, db, clipId, requestedLayoutAreaId);
  const { playEvent, row, stageCategory } = prepared;

  // Categories are independent surfaces: replacing a clip stops only its category.
  publishBrowserSourceStopForEvent(playEvent);
  publishBrowserSourceEvent(playEvent);

  return {
    status: 'playing',
    playback: 'browser_source',
    connected_clients: browserSourceClientsForEvent(playEvent),
    clip_id: clipId,
    clip_type: row.clip_type === 'video' ? 'video' : 'audio',
    stage_category_key: stageCategory?.key,
    stage_category_name: stageCategory?.name,
  };
}
