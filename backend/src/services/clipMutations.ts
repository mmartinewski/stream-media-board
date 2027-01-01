import { renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import type { Database as BetterDatabase } from 'better-sqlite3';
import type { AppPaths } from '../config/paths.js';
import {
  resolveCategoriesFromNames,
  setClipCategories,
} from '../db/repositories/clipCategories.js';
import { deleteClipById, updateClipDefaultLayoutAreaId } from '../db/repositories/clips.js';
import { getDefaultStageCategory } from '../db/repositories/stageCategories.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  clipMediaRef,
  prevalidateChannelPointsRewardForMedia,
  prevalidateChatCommandForMedia,
  prevalidatePowerUpForMedia,
  removeChatCommandForMedia,
  saveChatAndRewardForMedia,
  type ChatCommandInput,
} from './chatCommandService.js';
import type { ChannelPointsRewardInput } from './twitchRewardService.js';
import type { BitsPowerUpInput } from './twitchPowerUpService.js';
import { cutToMp3, cutToMp4 } from './ffmpeg.js';
import {
  probeVideoClipMetadata,
  updateClipVideoMetadata,
} from './videoClipMetadata.js';
import {
  deleteStagingBundle,
  readStagingMeta,
  stagingInputPath,
  stagingMetaExpired,
  type StagingMeta,
} from './stagingRegistry.js';
import { generateSquareThumbnail, parseCropMeta } from './thumbnail.js';
import { serializeVideoCrop, type VideoCropRect } from './videoCrop.js';
import { isValidTimeString, timeStringToSeconds } from './timeFormat.js';
import {
  assertStoredPathUnderDir,
  resolveStoredMediaPath,
  toStoredMediaPath,
} from './storedMediaPaths.js';

const MAX_CLIP_SECONDS = 300;
const STAGING_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type ClipType = 'audio' | 'video';

export interface NewClipInput {
  title: string;
  youtubeUrl: string;
  startTime: string;
  endTime: string;
  categoryNames: string[];
  tags: string;
  processId: string;
  cropJson: string | undefined;
  isFavorite: number;
  volume: number;
  audioNormalize: boolean;
  thumbnailBuffer: Buffer;
  originalFilename: string;
  mimeType: string | undefined;
  clipType: ClipType;
  videoOrientation?: string;
  defaultLayoutAreaId?: number | null;
  stageCategoryId?: number;
  /** Horizontal mirror applied only during playback; the file is never altered. */
  mirror?: number;
  /** Repeat the video until stopped or replaced by another clip. */
  loop?: number;
  /** Display-area crop for video clips. Null/undefined means full frame. */
  videoCrop?: VideoCropRect | null;
  chatCommand?: ChatCommandInput;
  channelPointsReward?: ChannelPointsRewardInput;
  bitsPowerUp?: BitsPowerUpInput;
}

function assertPathUnderDir(dir: string, filePath: string): void {
  const base = resolve(dir) + sep;
  const target = resolve(filePath);
  if (!target.toLowerCase().startsWith(base.toLowerCase())) {
    throw new HttpError(500, 'Path is outside the allowed directory.', 'path_safety');
  }
}

function pickUploadExt(originalFilename: string, mimeType: string | undefined): string {
  const ext = extname(originalFilename || '').toLowerCase();
  if (ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp') return ext;
  if (mimeType === 'image/png') return '.png';
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') return '.jpg';
  if (mimeType === 'image/webp') return '.webp';
  return '.jpg';
}

function validateTimesAgainstStaging(
  meta: StagingMeta,
  startTime: string,
  endTime: string,
): { startSec: number; endSec: number; durationSec: number } {
  if (!isValidTimeString(startTime) || !isValidTimeString(endTime)) {
    throw new HttpError(400, 'Invalid times (HH:MM:SS.mmm).', 'invalid_time');
  }
  const startSec = timeStringToSeconds(startTime);
  const endSec = timeStringToSeconds(endTime);
  if (endSec <= startSec) {
    throw new HttpError(400, 'end_time must be greater than start_time.', 'invalid_range');
  }
  const durationSec = endSec - startSec;
  if (durationSec > MAX_CLIP_SECONDS + 0.001) {
    throw new HttpError(400, 'The segment cannot exceed 5 minutes.', 'clip_too_long');
  }
  if (startSec < -0.001 || endSec > meta.durationSeconds + 0.05) {
    throw new HttpError(
      400,
      meta.mediaKind === 'video'
        ? 'Segment is outside the downloaded video duration.'
        : 'Segment is outside the downloaded audio duration.',
      'out_of_bounds',
    );
  }
  return { startSec, endSec, durationSec };
}

function parseClipType(value: string | undefined): ClipType {
  return value === 'video' ? 'video' : 'audio';
}

function resolveCategoriesOrThrow(
  db: BetterDatabase,
  names: string[],
): ReturnType<typeof resolveCategoriesFromNames> {
  try {
    return resolveCategoriesFromNames(db, names);
  } catch {
    throw new HttpError(400, 'At least one category is required.', 'missing_category');
  }
}

export async function createClipFromUpload(
  db: BetterDatabase,
  paths: AppPaths,
  input: NewClipInput,
): Promise<number> {
  const meta = readStagingMeta(paths.mediaTemp, input.processId);
  if (!meta || stagingMetaExpired(meta, STAGING_TTL_MS)) {
    throw new HttpError(400, 'Invalid process_id or expired staging.', 'invalid_process_id');
  }
  const clipType = parseClipType(input.clipType);
  if (clipType === 'video') {
    if (meta.mediaKind !== 'video') {
      throw new HttpError(400, 'Staging is not a video source.', 'invalid_staging_kind');
    }
    return createVideoClipFromUpload(db, paths, input, meta);
  }
  if (meta.mediaKind === 'video') {
    throw new HttpError(400, 'Staging is a video source; use clip_type=video.', 'invalid_staging_kind');
  }
  const { startSec, endSec, durationSec } = validateTimesAgainstStaging(
    meta,
    input.startTime,
    input.endTime,
  );

  const uploadExt = pickUploadExt(input.originalFilename, input.mimeType);
  const tmpOrig = join(paths.mediaThumbnails, `tmp_${input.processId}_orig${uploadExt}`);
  const tmpCrop = join(paths.mediaThumbnails, `tmp_${input.processId}_1x1.jpg`);
  const tmpMp3 = join(paths.mediaAudio, `tmp_${input.processId}.mp3`);

  writeFileSync(tmpOrig, input.thumbnailBuffer);
  const cropMeta = parseCropMeta(input.cropJson);
  let cropJsonOut: string;
  try {
    const applied = await generateSquareThumbnail(tmpOrig, tmpCrop, cropMeta);
    cropJsonOut = JSON.stringify(applied);
  } catch (err) {
    cleanupQuiet([tmpOrig, tmpCrop, tmpMp3]);
    throw err;
  }

  try {
    await cutToMp3({
      ffmpegExe: paths.ffmpegExe,
      inputFile: meta.audioPath,
      outputFile: tmpMp3,
      startSeconds: startSec,
      durationSeconds: durationSec,
      sourceDurationSeconds: meta.durationSeconds,
      normalizeAudio: input.audioNormalize,
    });
  } catch {
    cleanupQuiet([tmpOrig, tmpCrop, tmpMp3]);
    throw new HttpError(
      502,
      'Failed to trim/encode the audio (FFmpeg).',
      'ffmpeg_failed',
    );
  }

  let clipId = 0;
  let createdFinalFiles: string[] = [];
  try {
    clipId = db.transaction(() => {
      const categories = resolveCategoriesOrThrow(db, input.categoryNames);
      const tagsNorm = input.tags.trim().length ? input.tags.trim() : null;
      const info = db
        .prepare(
          `INSERT INTO clips (
            title, youtube_url, start_time, end_time, category_id, tags,
            thumbnail_original_path, thumbnail_cropped_path, thumbnail_crop_meta,
            audio_path, volume, audio_normalize, audio_fade, is_favorite
          ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          input.title.trim(),
          input.youtubeUrl.trim(),
          input.startTime.trim(),
          input.endTime.trim(),
          categories[0]?.id ?? null,
          tagsNorm,
          tmpOrig,
          tmpCrop,
          cropJsonOut,
          tmpMp3,
          clampVolume(input.volume),
          input.audioNormalize ? 1 : 0,
          0,
          input.isFavorite ? 1 : 0,
        );
      const id = Number(info.lastInsertRowid);
      const finalOrig = join(paths.mediaThumbnails, `${id}_original${uploadExt}`);
      const finalCrop = join(paths.mediaThumbnails, `${id}_1x1.jpg`);
      const finalMp3 = join(paths.mediaAudio, `${id}.mp3`);
      createdFinalFiles = [finalOrig, finalCrop, finalMp3];
      if (input.chatCommand || input.channelPointsReward || input.bitsPowerUp) {
        saveChatAndRewardForMedia(
          db,
          clipMediaRef(id),
          input.chatCommand,
          input.channelPointsReward,
          input.bitsPowerUp,
        );
      }
      renameSync(tmpOrig, finalOrig);
      renameSync(tmpCrop, finalCrop);
      renameSync(tmpMp3, finalMp3);
      assertPathUnderDir(paths.mediaThumbnails, finalOrig);
      assertPathUnderDir(paths.mediaThumbnails, finalCrop);
      assertPathUnderDir(paths.mediaAudio, finalMp3);
      db.prepare(
        `UPDATE clips SET thumbnail_original_path = ?, thumbnail_cropped_path = ?, audio_path = ? WHERE id = ?`,
      ).run(
        toStoredMediaPath(paths, finalOrig),
        toStoredMediaPath(paths, finalCrop),
        toStoredMediaPath(paths, finalMp3),
        id,
      );
      setClipCategories(
        db,
        id,
        categories.map((category) => category.id),
      );
      return id;
    })();
  } catch (err) {
    cleanupQuiet([tmpOrig, tmpCrop, tmpMp3, ...createdFinalFiles]);
    throw err;
  }

  deleteStagingBundle(paths.mediaTemp, input.processId);
  return clipId;
}

async function createVideoClipFromUpload(
  db: BetterDatabase,
  paths: AppPaths,
  input: NewClipInput,
  meta: StagingMeta,
): Promise<number> {
  const { startSec, durationSec } = validateTimesAgainstStaging(
    meta,
    input.startTime,
    input.endTime,
  );

  const uploadExt = pickUploadExt(input.originalFilename, input.mimeType);
  const tmpOrig = join(paths.mediaThumbnails, `tmp_${input.processId}_orig${uploadExt}`);
  const tmpCrop = join(paths.mediaThumbnails, `tmp_${input.processId}_1x1.jpg`);
  const tmpMp4 = join(paths.mediaVideo, `tmp_${input.processId}.mp4`);

  writeFileSync(tmpOrig, input.thumbnailBuffer);
  const cropMeta = parseCropMeta(input.cropJson);
  let cropJsonOut: string;
  try {
    const applied = await generateSquareThumbnail(tmpOrig, tmpCrop, cropMeta);
    cropJsonOut = JSON.stringify(applied);
  } catch (err) {
    cleanupQuiet([tmpOrig, tmpCrop, tmpMp4]);
    throw err;
  }

  try {
    await cutToMp4({
      ffmpegExe: paths.ffmpegExe,
      inputFile: stagingInputPath(meta),
      outputFile: tmpMp4,
      startSeconds: startSec,
      durationSeconds: durationSec,
    });
  } catch {
    cleanupQuiet([tmpOrig, tmpCrop, tmpMp4]);
    throw new HttpError(
      502,
      'Failed to trim/encode the video (FFmpeg).',
      'ffmpeg_failed',
    );
  }

  let clipId = 0;
  let createdFinalFiles: string[] = [];
  try {
    clipId = db.transaction(() => {
      const categories = resolveCategoriesOrThrow(db, input.categoryNames);
      const tagsNorm = input.tags.trim().length ? input.tags.trim() : null;
      const defaultStageCategory = getDefaultStageCategory(db);
      const info = db
        .prepare(
          `INSERT INTO clips (
            title, youtube_url, start_time, end_time, category_id, tags,
            thumbnail_original_path, thumbnail_cropped_path, thumbnail_crop_meta,
            audio_path, clip_type, video_path, default_layout_area_id, stage_category_id,
            video_crop_meta, mirror, loop, volume, audio_normalize, audio_fade, is_favorite
          ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          input.title.trim(),
          input.youtubeUrl.trim(),
          input.startTime.trim(),
          input.endTime.trim(),
          categories[0]?.id ?? null,
          tagsNorm,
          tmpOrig,
          tmpCrop,
          cropJsonOut,
          '',
          'video',
          tmpMp4,
          input.defaultLayoutAreaId ?? null,
          input.stageCategoryId ?? defaultStageCategory.id,
          serializeVideoCrop(input.videoCrop ?? null),
          input.mirror === 1 ? 1 : 0,
          input.loop === 1 ? 1 : 0,
          clampVolume(input.volume),
          0,
          0,
          input.isFavorite ? 1 : 0,
        );
      const id = Number(info.lastInsertRowid);
      const finalOrig = join(paths.mediaThumbnails, `${id}_original${uploadExt}`);
      const finalCrop = join(paths.mediaThumbnails, `${id}_1x1.jpg`);
      const finalMp4 = join(paths.mediaVideo, `${id}.mp4`);
      createdFinalFiles = [finalOrig, finalCrop, finalMp4];
      if (input.chatCommand || input.channelPointsReward || input.bitsPowerUp) {
        saveChatAndRewardForMedia(
          db,
          clipMediaRef(id),
          input.chatCommand,
          input.channelPointsReward,
          input.bitsPowerUp,
        );
      }
      renameSync(tmpOrig, finalOrig);
      renameSync(tmpCrop, finalCrop);
      renameSync(tmpMp4, finalMp4);
      assertPathUnderDir(paths.mediaThumbnails, finalOrig);
      assertPathUnderDir(paths.mediaThumbnails, finalCrop);
      assertPathUnderDir(paths.mediaVideo, finalMp4);
      db.prepare(
        `UPDATE clips SET thumbnail_original_path = ?, thumbnail_cropped_path = ?, video_path = ? WHERE id = ?`,
      ).run(
        toStoredMediaPath(paths, finalOrig),
        toStoredMediaPath(paths, finalCrop),
        toStoredMediaPath(paths, finalMp4),
        id,
      );
      setClipCategories(
        db,
        id,
        categories.map((category) => category.id),
      );
      return id;
    })();
  } catch (err) {
    cleanupQuiet([tmpOrig, tmpCrop, tmpMp4, ...createdFinalFiles]);
    throw err;
  }

  deleteStagingBundle(paths.mediaTemp, input.processId);
  const finalMp4 = join(paths.mediaVideo, `${clipId}.mp4`);
  const metadata = await probeVideoClipMetadata(paths, finalMp4, input.videoOrientation);
  updateClipVideoMetadata(db, clipId, metadata);
  return clipId;
}

function cleanupQuiet(pathsList: string[]): void {
  for (const p of pathsList) {
    try {
      unlinkSync(p);
    } catch {
      /* noop */
    }
  }
}

function pathsExceptExistingTargets(pathsList: string[], targets: string[]): string[] {
  const normalizedTargets = new Set(targets.map(normalizePathKey));
  return pathsList.filter((p) => !normalizedTargets.has(normalizePathKey(p)));
}

function normalizePathKey(filePath: string): string {
  return resolve(filePath).toLowerCase();
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 75;
  return Math.max(0, Math.min(300, Math.round(value)));
}

export interface UpdateClipMetadataInput {
  title: string;
  categoryNames: string[];
  tags: string;
  defaultLayoutAreaId?: number | null;
  stageCategoryId?: number;
  loop?: number;
  chatCommand?: ChatCommandInput;
  channelPointsReward?: ChannelPointsRewardInput;
  bitsPowerUp?: BitsPowerUpInput;
}

export function updateClipMetadata(
  db: BetterDatabase,
  clipId: number,
  input: UpdateClipMetadataInput,
): void {
  const row = db.prepare('SELECT id FROM clips WHERE id = ?').get(clipId) as
    | { id: number }
    | undefined;
  if (!row) {
    throw new HttpError(404, 'Clip not found.', 'clip_not_found');
  }

  const title = input.title.trim();
  if (!title) {
    throw new HttpError(400, 'Title is required.', 'missing_title');
  }

  db.transaction(() => {
    const categories = resolveCategoriesOrThrow(db, input.categoryNames);
    const tagsNorm = input.tags.trim().length ? input.tags.trim() : null;
    db.prepare('UPDATE clips SET title = ?, tags = ? WHERE id = ?').run(
      title,
      tagsNorm,
      clipId,
    );
    setClipCategories(
      db,
      clipId,
      categories.map((category) => category.id),
    );
    if (input.stageCategoryId !== undefined) {
      db.prepare('UPDATE clips SET stage_category_id = ? WHERE id = ?').run(
        input.stageCategoryId,
        clipId,
      );
    }
    if (input.defaultLayoutAreaId !== undefined) {
      updateClipDefaultLayoutAreaId(db, clipId, input.defaultLayoutAreaId);
    }
    if (input.loop !== undefined) {
      db.prepare('UPDATE clips SET loop = ? WHERE id = ?').run(
        input.loop === 1 ? 1 : 0,
        clipId,
      );
    }
    if (input.chatCommand || input.channelPointsReward || input.bitsPowerUp) {
      saveChatAndRewardForMedia(
        db,
        clipMediaRef(clipId),
        input.chatCommand,
        input.channelPointsReward,
        input.bitsPowerUp,
      );
    }
  })();
}

export interface UpdateClipInput {
  title: string;
  youtubeUrl: string;
  startTime: string;
  endTime: string;
  categoryNames: string[];
  tags: string;
  processId: string;
  cropJson: string | undefined;
  isFavorite: number;
  volume: number;
  audioNormalize: boolean;
  thumbnailBuffer?: Buffer;
  originalFilename?: string;
  mimeType?: string | undefined;
  clipType: ClipType;
  videoOrientation?: string;
  defaultLayoutAreaId?: number | null;
  stageCategoryId?: number;
  mirror?: number;
  loop?: number;
  /** Undefined preserves the stored crop; null explicitly removes it. */
  videoCrop?: VideoCropRect | null;
  /**
   * Optional cut range relative to the staged source when editing a saved
   * local clip. startTime/endTime remain the original source coordinates.
   */
  cutStartTime?: string;
  cutEndTime?: string;
  chatCommand?: ChatCommandInput;
  channelPointsReward?: ChannelPointsRewardInput;
  bitsPowerUp?: BitsPowerUpInput;
}

export async function updateClipFromUpload(
  db: BetterDatabase,
  paths: AppPaths,
  clipId: number,
  input: UpdateClipInput,
): Promise<void> {
  const row = db.prepare('SELECT * FROM clips WHERE id = ?').get(clipId) as
    | {
        id: number;
        clip_type: string;
        thumbnail_original_path: string;
        thumbnail_cropped_path: string;
        thumbnail_crop_meta: string | null;
        audio_path: string;
        video_path: string | null;
        default_layout_area_id: number | null;
        stage_category_id: number | null;
        video_crop_meta: string | null;
        mirror: number;
        loop: number;
      }
    | undefined;
  if (!row) {
    throw new HttpError(404, 'Clip not found.', 'clip_not_found');
  }

  if (input.chatCommand) {
    prevalidateChatCommandForMedia(
      db,
      clipMediaRef(clipId),
      input.chatCommand,
      input.title.trim(),
    );
  }
  prevalidateChannelPointsRewardForMedia(
    db,
    clipMediaRef(clipId),
    input.chatCommand,
    input.channelPointsReward,
  );
  prevalidatePowerUpForMedia(
    db,
    clipMediaRef(clipId),
    input.chatCommand,
    input.bitsPowerUp,
  );

  const existingOrig = resolveStoredMediaPath(paths, row.thumbnail_original_path);
  const existingCrop = resolveStoredMediaPath(paths, row.thumbnail_cropped_path);
  const existingAudio = resolveStoredMediaPath(paths, row.audio_path);
  const existingVideo = row.video_path ? resolveStoredMediaPath(paths, row.video_path) : null;

  const meta = readStagingMeta(paths.mediaTemp, input.processId);
  if (!meta || stagingMetaExpired(meta, STAGING_TTL_MS)) {
    throw new HttpError(400, 'Invalid process_id or expired staging.', 'invalid_process_id');
  }
  const clipType = parseClipType(input.clipType);
  if (clipType === 'video' || row.clip_type === 'video') {
    if (clipType !== 'video' || row.clip_type !== 'video' || meta.mediaKind !== 'video') {
      throw new HttpError(400, 'Video clip type mismatch.', 'invalid_clip_type');
    }
    await updateVideoClipFromUpload(db, paths, clipId, input, meta, {
      thumbnail_original_path: existingOrig,
      thumbnail_cropped_path: existingCrop,
      thumbnail_crop_meta: row.thumbnail_crop_meta,
      video_path: existingVideo,
      default_layout_area_id: row.default_layout_area_id,
      stage_category_id: row.stage_category_id,
      video_crop_meta: row.video_crop_meta,
      mirror: row.mirror,
      loop: row.loop,
    });
    return;
  }
  if (meta.mediaKind === 'video') {
    throw new HttpError(400, 'Staging is a video source; use clip_type=video.', 'invalid_staging_kind');
  }
  // Quick-edit stages the already-cut MP3: the cut happens in local clip time,
  // while start_time/end_time keep the original source coordinates.
  const cutStartTime = input.cutStartTime ?? input.startTime;
  const cutEndTime = input.cutEndTime ?? input.endTime;
  const { startSec, endSec, durationSec } = validateTimesAgainstStaging(
    meta,
    cutStartTime,
    cutEndTime,
  );

  const tmpMp3 = join(paths.mediaAudio, `tmp_put_${input.processId}.mp3`);
  try {
    await cutToMp3({
      ffmpegExe: paths.ffmpegExe,
      inputFile: meta.audioPath,
      outputFile: tmpMp3,
      startSeconds: startSec,
      durationSeconds: durationSec,
      sourceDurationSeconds: meta.durationSeconds,
      normalizeAudio: input.audioNormalize,
    });
  } catch {
    cleanupQuiet([tmpMp3]);
    throw new HttpError(502, 'Failed to trim/encode the audio.', 'ffmpeg_failed');
  }

  let newOrig = existingOrig;
  let newCrop = existingCrop;
  let cropMetaOut = row.thumbnail_crop_meta ?? '';

  if (input.thumbnailBuffer && input.thumbnailBuffer.length > 0) {
    const uploadExt = pickUploadExt(
      input.originalFilename ?? '',
      input.mimeType,
    );
    const tmpOrig = join(paths.mediaThumbnails, `tmp_put_${input.processId}_orig${uploadExt}`);
    const tmpCrop = join(paths.mediaThumbnails, `tmp_put_${input.processId}_1x1.jpg`);
    writeFileSync(tmpOrig, input.thumbnailBuffer);
    try {
      const applied = await generateSquareThumbnail(
        tmpOrig,
        tmpCrop,
        parseCropMeta(input.cropJson),
      );
      cropMetaOut = JSON.stringify(applied);
    } catch (err) {
      cleanupQuiet([tmpOrig, tmpCrop, tmpMp3]);
      throw err;
    }
    newOrig = join(paths.mediaThumbnails, `${clipId}_original${uploadExt}`);
    newCrop = join(paths.mediaThumbnails, `${clipId}_1x1.jpg`);
    try {
      cleanupQuiet([newOrig, newCrop]);
      renameSync(tmpOrig, newOrig);
      renameSync(tmpCrop, newCrop);
    } catch (err) {
      cleanupQuiet([tmpOrig, tmpCrop, tmpMp3]);
      throw err;
    }
    cleanupQuiet(pathsExceptExistingTargets([
      existingOrig,
      existingCrop,
    ], [newOrig, newCrop]));
  } else if (input.cropJson) {
    const parsed = parseCropMeta(input.cropJson);
    if (parsed) {
      const tmpCrop = join(paths.mediaThumbnails, `tmp_put_${input.processId}_re.jpg`);
      try {
        const applied = await generateSquareThumbnail(
          existingOrig,
          tmpCrop,
          parsed,
        );
        cropMetaOut = JSON.stringify(applied);
        try {
          unlinkSync(existingCrop);
        } catch {
          /* noop */
        }
        renameSync(tmpCrop, newCrop);
      } catch (err) {
        cleanupQuiet([tmpCrop]);
        throw err;
      }
    }
  }

  const finalMp3 = join(paths.mediaAudio, `${clipId}.mp3`);
  try {
    cleanupQuiet([finalMp3]);
    renameSync(tmpMp3, finalMp3);
  } catch (err) {
    cleanupQuiet([tmpMp3]);
    throw err;
  }
  cleanupQuiet(pathsExceptExistingTargets([existingAudio], [finalMp3]));

  const tagsNorm = input.tags.trim().length ? input.tags.trim() : null;
  db.transaction(() => {
    const categories = resolveCategoriesOrThrow(db, input.categoryNames);
    db.prepare(
      `UPDATE clips SET
        title = ?, youtube_url = ?, start_time = ?, end_time = ?,
        tags = ?,
        thumbnail_original_path = ?, thumbnail_cropped_path = ?, thumbnail_crop_meta = ?,
        audio_path = ?, volume = ?, audio_normalize = ?, audio_fade = ?, is_favorite = ?
      WHERE id = ?`,
    ).run(
      input.title.trim(),
      input.youtubeUrl.trim(),
      input.startTime.trim(),
      input.endTime.trim(),
      tagsNorm,
      toStoredMediaPath(paths, newOrig),
      toStoredMediaPath(paths, newCrop),
      cropMetaOut || null,
      toStoredMediaPath(paths, finalMp3),
      clampVolume(input.volume),
      input.audioNormalize ? 1 : 0,
      0,
      input.isFavorite ? 1 : 0,
      clipId,
    );
    setClipCategories(
      db,
      clipId,
      categories.map((category) => category.id),
    );
    if (input.chatCommand || input.channelPointsReward || input.bitsPowerUp) {
      saveChatAndRewardForMedia(
        db,
        clipMediaRef(clipId),
        input.chatCommand,
        input.channelPointsReward,
        input.bitsPowerUp,
      );
    }
  })();

  deleteStagingBundle(paths.mediaTemp, input.processId);
}

async function updateVideoClipFromUpload(
  db: BetterDatabase,
  paths: AppPaths,
  clipId: number,
  input: UpdateClipInput,
  meta: StagingMeta,
  row: {
    thumbnail_original_path: string;
    thumbnail_cropped_path: string;
    thumbnail_crop_meta: string | null;
    video_path: string | null;
    default_layout_area_id: number | null;
    stage_category_id: number | null;
    video_crop_meta: string | null;
    mirror: number;
    loop: number;
  },
): Promise<void> {
  // Quick-edit stages the already-cut MP4: the cut happens in local clip time,
  // while start_time/end_time keep the original source coordinates.
  const cutStartTime = input.cutStartTime ?? input.startTime;
  const cutEndTime = input.cutEndTime ?? input.endTime;
  const { startSec, durationSec } = validateTimesAgainstStaging(
    meta,
    cutStartTime,
    cutEndTime,
  );

  const tmpMp4 = join(paths.mediaVideo, `tmp_put_${input.processId}.mp4`);
  try {
    await cutToMp4({
      ffmpegExe: paths.ffmpegExe,
      inputFile: stagingInputPath(meta),
      outputFile: tmpMp4,
      startSeconds: startSec,
      durationSeconds: durationSec,
    });
  } catch {
    cleanupQuiet([tmpMp4]);
    throw new HttpError(502, 'Failed to trim/encode the video.', 'ffmpeg_failed');
  }

  let newOrig = row.thumbnail_original_path;
  let newCrop = row.thumbnail_cropped_path;
  let cropMetaOut = row.thumbnail_crop_meta ?? '';

  if (input.thumbnailBuffer && input.thumbnailBuffer.length > 0) {
    const uploadExt = pickUploadExt(
      input.originalFilename ?? '',
      input.mimeType,
    );
    const tmpOrig = join(paths.mediaThumbnails, `tmp_put_${input.processId}_orig${uploadExt}`);
    const tmpCrop = join(paths.mediaThumbnails, `tmp_put_${input.processId}_1x1.jpg`);
    writeFileSync(tmpOrig, input.thumbnailBuffer);
    try {
      const applied = await generateSquareThumbnail(
        tmpOrig,
        tmpCrop,
        parseCropMeta(input.cropJson),
      );
      cropMetaOut = JSON.stringify(applied);
    } catch (err) {
      cleanupQuiet([tmpOrig, tmpCrop, tmpMp4]);
      throw err;
    }
    newOrig = join(paths.mediaThumbnails, `${clipId}_original${uploadExt}`);
    newCrop = join(paths.mediaThumbnails, `${clipId}_1x1.jpg`);
    try {
      cleanupQuiet([newOrig, newCrop]);
      renameSync(tmpOrig, newOrig);
      renameSync(tmpCrop, newCrop);
    } catch (err) {
      cleanupQuiet([tmpOrig, tmpCrop, tmpMp4]);
      throw err;
    }
    cleanupQuiet(pathsExceptExistingTargets([
      row.thumbnail_original_path,
      row.thumbnail_cropped_path,
    ], [newOrig, newCrop]));
  } else if (input.cropJson) {
    const parsed = parseCropMeta(input.cropJson);
    if (parsed) {
      const tmpCrop = join(paths.mediaThumbnails, `tmp_put_${input.processId}_re.jpg`);
      try {
        const applied = await generateSquareThumbnail(
          row.thumbnail_original_path,
          tmpCrop,
          parsed,
        );
        cropMetaOut = JSON.stringify(applied);
        try {
          unlinkSync(row.thumbnail_cropped_path);
        } catch {
          /* noop */
        }
        renameSync(tmpCrop, newCrop);
      } catch (err) {
        cleanupQuiet([tmpCrop]);
        throw err;
      }
    }
  }

  const finalMp4 = join(paths.mediaVideo, `${clipId}.mp4`);
  try {
    cleanupQuiet([finalMp4]);
    renameSync(tmpMp4, finalMp4);
  } catch (err) {
    cleanupQuiet([tmpMp4]);
    throw err;
  }
  if (row.video_path) {
    cleanupQuiet(pathsExceptExistingTargets([row.video_path], [finalMp4]));
  }

  const tagsNorm = input.tags.trim().length ? input.tags.trim() : null;
  const defaultStageCategory = getDefaultStageCategory(db);
  const stageCategoryId =
    input.stageCategoryId ?? row.stage_category_id ?? defaultStageCategory.id;
  const stageCategoryChanged = stageCategoryId !== row.stage_category_id;
  const defaultLayoutAreaId =
    input.defaultLayoutAreaId !== undefined
      ? input.defaultLayoutAreaId
      : stageCategoryChanged
        ? null
        : row.default_layout_area_id;
  const mirror = input.mirror !== undefined ? (input.mirror === 1 ? 1 : 0) : row.mirror;
  const loop = input.loop !== undefined ? (input.loop === 1 ? 1 : 0) : row.loop;
  const videoCropMeta =
    input.videoCrop === undefined
      ? row.video_crop_meta
      : serializeVideoCrop(input.videoCrop);
  const metadata = await probeVideoClipMetadata(paths, finalMp4, input.videoOrientation);

  db.transaction(() => {
    const categories = resolveCategoriesOrThrow(db, input.categoryNames);
    db.prepare(
      `UPDATE clips SET
        title = ?, youtube_url = ?, start_time = ?, end_time = ?,
        tags = ?,
        thumbnail_original_path = ?, thumbnail_cropped_path = ?, thumbnail_crop_meta = ?,
        video_path = ?, default_layout_area_id = ?, stage_category_id = ?,
        video_crop_meta = ?, mirror = ?, loop = ?,
        volume = ?, audio_normalize = ?, audio_fade = ?, is_favorite = ?
      WHERE id = ?`,
    ).run(
      input.title.trim(),
      input.youtubeUrl.trim(),
      input.startTime.trim(),
      input.endTime.trim(),
      tagsNorm,
      toStoredMediaPath(paths, newOrig),
      toStoredMediaPath(paths, newCrop),
      cropMetaOut || null,
      toStoredMediaPath(paths, finalMp4),
      defaultLayoutAreaId,
      stageCategoryId,
      videoCropMeta,
      mirror,
      loop,
      clampVolume(input.volume),
      0,
      0,
      input.isFavorite ? 1 : 0,
      clipId,
    );
    setClipCategories(
      db,
      clipId,
      categories.map((category) => category.id),
    );
    updateClipVideoMetadata(db, clipId, metadata);
    if (input.chatCommand || input.channelPointsReward || input.bitsPowerUp) {
      saveChatAndRewardForMedia(
        db,
        clipMediaRef(clipId),
        input.chatCommand,
        input.channelPointsReward,
        input.bitsPowerUp,
      );
    }
  })();

  deleteStagingBundle(paths.mediaTemp, input.processId);
}

/**
 * Single record-deletion path for clips. Phase 1B extends this transaction to
 * cancel pending Channel Points redemptions before the command/reward is removed.
 */
export function deleteClipRecordWithDependents(
  db: BetterDatabase,
  clipId: number,
): boolean {
  return db.transaction(() => {
    removeChatCommandForMedia(db, clipMediaRef(clipId));
    return deleteClipById(db, clipId);
  })();
}

export function deleteClipFiles(
  paths: AppPaths,
  row: {
    thumbnail_original_path: string;
    thumbnail_cropped_path: string;
    audio_path: string;
    video_path?: string | null;
  },
): void {
  for (const stored of [
    row.thumbnail_original_path,
    row.thumbnail_cropped_path,
    row.audio_path,
    row.video_path ?? '',
  ]) {
    if (!stored) continue;
    const absolute = resolveStoredMediaPath(paths, stored);
    try {
      unlinkSync(absolute);
    } catch {
      /* noop */
    }
  }
}

export function assertClipPathsBelongToApp(
  paths: AppPaths,
  row: {
    clip_type?: string;
    thumbnail_original_path: string;
    thumbnail_cropped_path: string;
    audio_path: string;
    video_path?: string | null;
  },
): void {
  assertStoredPathUnderDir(paths, paths.mediaThumbnails, row.thumbnail_original_path);
  assertStoredPathUnderDir(paths, paths.mediaThumbnails, row.thumbnail_cropped_path);
  if (row.clip_type === 'video') {
    if (!row.video_path) {
      throw new HttpError(404, 'Video file not found.', 'video_missing');
    }
    assertStoredPathUnderDir(paths, paths.mediaVideo, row.video_path);
    return;
  }
  if (row.audio_path) {
    assertStoredPathUnderDir(paths, paths.mediaAudio, row.audio_path);
  }
}
