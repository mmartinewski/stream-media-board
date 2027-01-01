import { existsSync } from 'node:fs';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { clipMultipart } from '../middleware/multipart.js';
import { resolvePaths } from '../config/paths.js';
import { getDb } from '../db/connection.js';
import {
  getClipById,
  listClipsForDashboard,
  type ClipListRow,
} from '../db/repositories/clips.js';
import {
  getCategoriesForClip,
  getCategoriesForClips,
} from '../db/repositories/clipCategories.js';
import { listCategories } from '../db/repositories/categories.js';
import { getPlaybackVolume } from '../db/repositories/settings.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  assertClipPathsBelongToApp,
  createClipFromUpload,
  deleteClipFiles,
  deleteClipRecordWithDependents,
  updateClipFromUpload,
  updateClipMetadata,
} from '../services/clipMutations.js';
import {
  getChatCommandDtoByMedia,
  getChatCommandsByClipIds,
  type ChatCommandDto,
} from '../db/repositories/chatCommands.js';
import {
  clipMediaRef,
  parseChatCommandField,
} from '../services/chatCommandService.js';
import {
  parseChannelPointsRewardField,
  prepareRewardCleanupForCommandMutation,
  removeRewardConfigsRemoteForCommand,
  syncCommandRewardsWithTwitch,
} from '../services/twitchRewardService.js';
import { parseBitsPowerUpField } from '../services/twitchPowerUpService.js';
import { removeCommandIcons } from '../services/chatCommandIconService.js';
import { isValidProcessId } from '../services/stagingRegistry.js';
import { isValidYoutubeUrl } from '../services/youtube.js';
import { parseVideoOrientation } from '../services/videoOrientation.js';
import {
  assertLayoutAreaExists,
  getLayoutAreaById,
  parseOptionalLayoutAreaId,
} from '../db/repositories/layoutAreas.js';
import {
  getDefaultStageCategory,
  getStageCategoryById,
  resolveStageCategoryForClip,
} from '../db/repositories/stageCategories.js';
import { stageExistingAudio, stageExistingVideo } from './prefetch.js';
import { resolveStoredMediaPath } from '../services/storedMediaPaths.js';
import { clipThumbnailUrls } from '../services/clipThumbnail.js';
import {
  parseVideoCropMeta,
  readVideoCropField,
  type VideoCropRect,
} from '../services/videoCrop.js';

interface SectionFavorites {
  type: 'favorites';
  title: 'Favorites';
  clips: ClipDto[];
}
interface SectionCategory {
  type: 'category';
  category: { id: number | null; name: string };
  clips: ClipDto[];
}

interface CategoryRef {
  id: number;
  name: string;
}

interface ClipDto {
  id: number;
  title: string;
  clip_type: 'audio' | 'video';
  category: { id: number | null; name: string | null };
  categories: CategoryRef[];
  tags: string;
  thumbnail_cropped_url: string;
  volume: number;
  audio_normalize: number;
  audio_fade: number;
  is_favorite: number;
  created_at: string;
  video_orientation?: 'landscape' | 'portrait' | null;
  default_layout_area_id?: number | null;
  stage_category_id?: number | null;
  mirror?: number;
  loop?: number;
  video_crop?: VideoCropRect | null;
  chat_command?: ChatCommandDto | null;
}

export function clipsRouter(): Router {
  const router = Router();
  const paths = resolvePaths();

  // Clip JSON carries versioned thumbnail URLs and other mutable metadata.
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const listHandler = (req: Request, res: Response) => {
    const db = getDb(paths.databaseFile);
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const rows = listClipsForDashboard(db, search);
    const clipIds = [...new Set(rows.map((row) => row.id))];
    const categoriesByClip = getCategoriesForClips(db, clipIds);
    const commandsByClip = getChatCommandsByClipIds(db, clipIds);

    const favorites: ClipDto[] = [];
    const favoriteIds = new Set<number>();
    const byCategory = new Map<string, SectionCategory>();

    for (const row of rows) {
      const dto = toClipDto(
        paths,
        row,
        categoriesByClip.get(row.id) ?? [],
        commandsByClip.get(row.id) ?? null,
      );

      if (row.is_favorite === 1 && !favoriteIds.has(row.id)) {
        favoriteIds.add(row.id);
        favorites.push(dto);
      }

      const key = row.category_name ?? '';
      const existing = byCategory.get(key);
      if (existing) {
        existing.clips.push(dto);
      } else {
        byCategory.set(key, {
          type: 'category',
          category: {
            id: row.section_category_id,
            name: row.category_name ?? '(uncategorized)',
          },
          clips: [dto],
        });
      }
    }

    const favoritesSection: SectionFavorites = {
      type: 'favorites',
      title: 'Favorites',
      clips: favorites,
    };

    const categorySections = Array.from(byCategory.values()).sort((a, b) =>
      compareCategoryName(a.category.name, b.category.name),
    );

    res.json({
      sections: [favoritesSection, ...categorySections],
      playback_volume: getPlaybackVolume(db),
    });
  };

  router.get('/', listHandler);
  router.get('', listHandler);

  router.get('/suggestions/categories', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const q = query.toLocaleLowerCase('en');
      const categories = listCategories(db)
        .filter((category) => !q || category.name.toLocaleLowerCase('en').includes(q))
        .slice(0, 10)
        .map((category) => ({ id: category.id, name: category.name }));
      res.json({ categories });
    } catch (err) {
      next(err);
    }
  });

  router.get('/suggestions/tags', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const q = query.toLocaleLowerCase('en');
      const rows = db.prepare('SELECT tags FROM clips WHERE tags IS NOT NULL AND tags <> ?').all('') as Array<{
        tags: string | null;
      }>;
      const seen = new Map<string, string>();
      for (const row of rows) {
        for (const tag of parseTags(row.tags ?? '')) {
          const key = tag.toLocaleLowerCase('en');
          if (!seen.has(key)) seen.set(key, tag);
        }
      }
      const tags = Array.from(seen.values())
        .filter((tag) => !q || tag.toLocaleLowerCase('en').includes(q))
        .sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
        .slice(0, 10);
      res.json({ tags });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    clipMultipart.single('thumbnail'),
    (req: Request, res: Response, next: NextFunction) => {
      void (async () => {
        try {
          const db = getDb(paths.databaseFile);
          const file = req.file;
          if (!file?.buffer?.length) {
            throw new HttpError(400, 'Thumbnail is required (<= 1 MB).', 'missing_thumbnail');
          }
          const body = req.body as Record<string, unknown>;
          const youtubeUrl = field(body, 'youtube_url');
          const startTime = field(body, 'start_time');
          const endTime = field(body, 'end_time');
          const title = field(body, 'title');
          const categoryNames = parseCategoryNames(body);
          const tags = field(body, 'tags');
          const processId = field(body, 'process_id');
          const cropJson = field(body, 'thumbnail_crop_meta') || undefined;
          const volume = parseVolume(field(body, 'volume'));
          const audioNormalize = parseBooleanFlag(field(body, 'audio_normalize'));
          const favRaw = field(body, 'is_favorite');
          const isFavorite = favRaw === '1' || favRaw === 'true' ? 1 : 0;
          const clipType = parseClipTypeField(field(body, 'clip_type'));
          const videoOrientation = parseVideoOrientationField(body, clipType);
          const stageCategoryId =
            clipType === 'video'
              ? (parseClipStageCategoryField(db, body, clipType) ??
                getDefaultStageCategory(db).id)
              : undefined;
          const defaultLayoutAreaId = parseClipDefaultLayoutAreaField(
            db,
            body,
            clipType,
            stageCategoryId,
          );
          const mirror = parseClipMirrorField(body, clipType) ?? 0;
          const loop = parseClipLoopField(body, clipType) ?? 0;
          const videoCropField = clipType === 'video' ? readVideoCropField(body) : null;
          const chatCommand = parseChatCommandField(body);
          const channelPointsReward = parseChannelPointsRewardField(body);
          const bitsPowerUp = parseBitsPowerUpField(body);

          if (!title) {
            throw new HttpError(400, 'Title is required.', 'missing_title');
          }
          if (categoryNames.length === 0) {
            throw new HttpError(400, 'At least one category is required.', 'missing_category');
          }
          if (!isValidProcessId(processId)) {
            throw new HttpError(400, 'Invalid process_id.', 'invalid_process_id');
          }
          if (!isValidSourceUrl(youtubeUrl)) {
            throw new HttpError(400, 'Invalid source URL.', 'invalid_source_url');
          }

          const id = await createClipFromUpload(db, paths, {
            title,
            youtubeUrl,
            startTime,
            endTime,
            categoryNames,
            tags,
            processId,
            cropJson,
            isFavorite,
            volume,
            audioNormalize,
            thumbnailBuffer: file.buffer,
            originalFilename: file.originalname ?? 'thumb.jpg',
            mimeType: file.mimetype,
            clipType,
            videoOrientation,
            defaultLayoutAreaId,
            stageCategoryId,
            mirror: clipType === 'video' ? mirror : undefined,
            loop: clipType === 'video' ? loop : 0,
            videoCrop: videoCropField?.value ?? null,
            chatCommand,
            channelPointsReward,
            bitsPowerUp,
          });
          const commandAfter = getChatCommandDtoByMedia(db, clipMediaRef(id));
          if (commandAfter) {
            await syncCommandRewardsWithTwitch(db, commandAfter.id);
          }
          res.status(201).json({
            id,
            message: 'Clip created.',
            chat_command: getChatCommandDtoByMedia(db, clipMediaRef(id)) ?? null,
          });
        } catch (err) {
          next(err);
        }
      })();
    },
  );

  router.get('/:id/audio', (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseClipId(req.params.id);
      const db = getDb(paths.databaseFile);
      const row = getClipById(db, id);
      if (!row) {
        throw new HttpError(404, 'Clip not found.', 'clip_not_found');
      }
      if (row.clip_type === 'video') {
        throw new HttpError(400, 'This clip is a video overlay, not audio.', 'clip_is_video');
      }
      assertClipPathsBelongToApp(paths, row);
      const audioPath = resolveStoredMediaPath(paths, row.audio_path);
      if (!existsSync(audioPath)) {
        throw new HttpError(404, 'Audio file not found.', 'audio_missing');
      }
      res.setHeader('Content-Type', 'audio/mpeg');
      const asDownload =
        req.query.download === '1' ||
        req.query.download === 'true' ||
        String(req.query.download ?? '').toLowerCase() === 'yes';
      if (asDownload) {
        res.download(audioPath, `${toDownloadFilename(row.title)}.mp3`);
        return;
      }
      res.sendFile(audioPath);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/video', (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseClipId(req.params.id);
      const db = getDb(paths.databaseFile);
      const row = getClipById(db, id);
      if (!row) {
        throw new HttpError(404, 'Clip not found.', 'clip_not_found');
      }
      if (row.clip_type !== 'video') {
        throw new HttpError(400, 'This clip is not a video overlay.', 'clip_is_audio');
      }
      assertClipPathsBelongToApp(paths, row);
      const videoPath = row.video_path ? resolveStoredMediaPath(paths, row.video_path) : '';
      if (!videoPath || !existsSync(videoPath)) {
        throw new HttpError(404, 'Video file not found.', 'video_missing');
      }
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Accept-Ranges', 'bytes');
      const asDownload =
        req.query.download === '1' ||
        req.query.download === 'true' ||
        String(req.query.download ?? '').toLowerCase() === 'yes';
      if (asDownload) {
        res.download(videoPath, `${toDownloadFilename(row.title)}.mp4`);
        return;
      }
      res.sendFile(videoPath);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseClipId(req.params.id);
      const db = getDb(paths.databaseFile);
      const row = getClipById(db, id);
      if (!row) {
        throw new HttpError(404, 'Clip not found.', 'clip_not_found');
      }
      const categories = getCategoriesForClip(db, id);
      res.json({
        id: row.id,
        title: row.title,
        clip_type: row.clip_type === 'video' ? 'video' : 'audio',
        youtube_url: row.youtube_url,
        start_time: row.start_time,
        end_time: row.end_time,
        categories,
        category: categories[0] ?? { id: null, name: null },
        tags: row.tags ?? '',
        thumbnail_crop_meta: row.thumbnail_crop_meta,
        ...clipThumbnailUrls(paths, row),
        volume: row.volume,
        audio_normalize: row.audio_normalize,
        audio_fade: row.audio_fade,
        is_favorite: row.is_favorite,
        created_at: row.created_at,
        video_width: row.video_width,
        video_height: row.video_height,
        video_orientation: row.video_orientation,
        default_layout_area_id:
          row.clip_type === 'video' ? row.default_layout_area_id : undefined,
        stage_category_id:
          row.clip_type === 'video'
            ? resolveStageCategoryForClip(db, row.stage_category_id).id
            : undefined,
        mirror: row.clip_type === 'video' ? row.mirror : undefined,
        loop: row.clip_type === 'video' ? row.loop : undefined,
        video_crop:
          row.clip_type === 'video'
            ? (parseVideoCropMeta(row.video_crop_meta) ?? null)
            : undefined,
        chat_command: getChatCommandDtoByMedia(db, clipMediaRef(id)) ?? null,
      });
    } catch (err) {
      next(err);
    }
  });

  router.put(
    '/:id',
    clipMultipart.single('thumbnail'),
    (req: Request, res: Response, next: NextFunction) => {
      void (async () => {
        try {
          const id = parseClipId(req.params.id);
          const db = getDb(paths.databaseFile);
          const body = req.body as Record<string, unknown>;
          const youtubeUrl = field(body, 'youtube_url');
          const startTime = field(body, 'start_time');
          const endTime = field(body, 'end_time');
          const title = field(body, 'title');
          const categoryNames = parseCategoryNames(body);
          const tags = field(body, 'tags');
          const processId = field(body, 'process_id');
          const cropJson = field(body, 'thumbnail_crop_meta') || undefined;
          const volume = parseVolume(field(body, 'volume'));
          const audioNormalize = parseBooleanFlag(field(body, 'audio_normalize'));
          const favRaw = field(body, 'is_favorite');
          const isFavorite = favRaw === '1' || favRaw === 'true' ? 1 : 0;
          const clipType = parseClipTypeField(field(body, 'clip_type'));
          const videoOrientation = parseVideoOrientationField(body, clipType);
          const trackedRow = getClipById(db, id);
          const currentStageCategoryId =
            clipType === 'video'
              ? (trackedRow?.stage_category_id ?? getDefaultStageCategory(db).id)
              : undefined;
          const requestedStageCategoryId = parseClipStageCategoryField(db, body, clipType);
          const targetStageCategoryId = requestedStageCategoryId ?? currentStageCategoryId;
          const stageCategoryChanged =
            clipType === 'video' &&
            requestedStageCategoryId !== undefined &&
            requestedStageCategoryId !== currentStageCategoryId;
          const parsedDefaultLayoutAreaId = parseClipDefaultLayoutAreaField(
            db,
            body,
            clipType,
            targetStageCategoryId,
          );
          const defaultLayoutAreaId =
            parsedDefaultLayoutAreaId === undefined && stageCategoryChanged
              ? null
              : parsedDefaultLayoutAreaId;
          const mirror = parseClipMirrorField(body, clipType);
          const loop = parseClipLoopField(body, clipType);
          const videoCropField = clipType === 'video' ? readVideoCropField(body) : null;
          const cutStartTime = field(body, 'cut_start_time');
          const cutEndTime = field(body, 'cut_end_time');
          const chatCommand = parseChatCommandField(body);
          const channelPointsReward = parseChannelPointsRewardField(body);
          const bitsPowerUp = parseBitsPowerUpField(body);
          const file = req.file;

          if (!title) {
            throw new HttpError(400, 'Title is required.', 'missing_title');
          }
          if (categoryNames.length === 0) {
            throw new HttpError(400, 'At least one category is required.', 'missing_category');
          }
          if (!isValidProcessId(processId)) {
            throw new HttpError(400, 'Invalid process_id.', 'invalid_process_id');
          }
          if (!isValidSourceUrl(youtubeUrl)) {
            throw new HttpError(400, 'Invalid source URL.', 'invalid_source_url');
          }

          const existingCommand = getChatCommandDtoByMedia(db, clipMediaRef(id));
          await prepareRewardCleanupForCommandMutation(
            db,
            existingCommand?.id,
            chatCommand,
            channelPointsReward,
            bitsPowerUp,
          );

          await updateClipFromUpload(db, paths, id, {
            title,
            youtubeUrl,
            startTime,
            endTime,
            categoryNames,
            tags,
            processId,
            cropJson,
            isFavorite,
            volume,
            audioNormalize,
            thumbnailBuffer: file?.buffer,
            originalFilename: file?.originalname,
            mimeType: file?.mimetype,
            clipType,
            videoOrientation,
            defaultLayoutAreaId,
            stageCategoryId: targetStageCategoryId,
            mirror,
            loop,
            // Missing field preserves the stored crop (older clients stay safe).
            videoCrop: videoCropField?.provided ? videoCropField.value : undefined,
            cutStartTime: cutStartTime || undefined,
            cutEndTime: cutEndTime || undefined,
            chatCommand,
            channelPointsReward,
            bitsPowerUp,
          });
          const commandAfter = getChatCommandDtoByMedia(db, clipMediaRef(id));
          if (commandAfter) {
            await syncCommandRewardsWithTwitch(db, commandAfter.id);
          }
          res.json({
            id,
            message: 'Clip updated.',
            chat_command: getChatCommandDtoByMedia(db, clipMediaRef(id)) ?? null,
          });
        } catch (err) {
          next(err);
        }
      })();
    },
  );

  router.patch('/:id/metadata', (req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      try {
        const id = parseClipId(req.params.id);
        const db = getDb(paths.databaseFile);
        const row = getClipById(db, id);
        if (!row) {
          throw new HttpError(404, 'Clip not found.', 'clip_not_found');
        }
        const body = (req.body ?? {}) as {
          title?: unknown;
          category?: unknown;
          categories?: unknown;
          tags?: unknown;
          default_layout_area_id?: unknown;
          stage_category_id?: unknown;
          loop?: unknown;
          chat_command?: unknown;
          channel_points_reward?: unknown;
        };
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const categoryNames = parseCategoryNamesFromJson(body);
        const tags = typeof body.tags === 'string' ? body.tags : '';
        const chatCommand = parseChatCommandField(body as Record<string, unknown>);
        const rewardInput = parseChannelPointsRewardField(
          body as Record<string, unknown>,
        );
        const powerUpInput = parseBitsPowerUpField(body as Record<string, unknown>);
        const metadataInput: Parameters<typeof updateClipMetadata>[2] = {
          title,
          categoryNames,
          tags,
          chatCommand,
          channelPointsReward: rewardInput,
          bitsPowerUp: powerUpInput,
        };
        if (row.clip_type === 'video') {
        let targetStageCategoryId = resolveStageCategoryForClip(
          db,
          row.stage_category_id,
        ).id;
        let stageCategoryChanged = false;
        if ('stage_category_id' in body) {
          const raw = Number(body.stage_category_id);
          if (!Number.isInteger(raw) || raw < 1) {
            throw new HttpError(400, 'Invalid stage category ID.', 'invalid_stage_category_id');
          }
          if (!getStageCategoryById(db, raw)) {
            throw new HttpError(400, 'Stage category not found.', 'stage_category_not_found');
          }
          targetStageCategoryId = raw;
          stageCategoryChanged = raw !== row.stage_category_id;
          metadataInput.stageCategoryId = raw;
          // Moving to another category invalidates an area chosen for the old one.
          if (stageCategoryChanged && !('default_layout_area_id' in body)) {
            metadataInput.defaultLayoutAreaId = null;
          }
        }
        if ('default_layout_area_id' in body) {
          const areaId = parseOptionalLayoutAreaId(body.default_layout_area_id);
          if (areaId != null) {
            assertLayoutAreaExists(db, areaId);
            const area = getLayoutAreaById(db, areaId);
            if (!area || area.stage_category_id !== targetStageCategoryId) {
              throw new HttpError(
                400,
                'Layout area does not belong to the clip stage category.',
                'layout_area_wrong_stage_category',
              );
            }
          }
          metadataInput.defaultLayoutAreaId = areaId;
        }
          if ('loop' in body) {
            metadataInput.loop = parseBooleanish(body.loop) ? 1 : 0;
          }
        }
        const existingCommand = getChatCommandDtoByMedia(db, clipMediaRef(id));
        await prepareRewardCleanupForCommandMutation(
          db,
          existingCommand?.id,
          chatCommand,
          rewardInput,
          powerUpInput,
        );
        updateClipMetadata(db, id, metadataInput);
        const commandAfter = getChatCommandDtoByMedia(db, clipMediaRef(id));
        if (commandAfter) {
          await syncCommandRewardsWithTwitch(db, commandAfter.id);
        }
        res.json({
          id,
          message: 'Metadata updated.',
          chat_command: getChatCommandDtoByMedia(db, clipMediaRef(id)) ?? null,
        });
      } catch (err) {
        next(err);
      }
    })();
  });

  router.patch('/:id/volume', (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseClipId(req.params.id);
      const db = getDb(paths.databaseFile);
      const row = getClipById(db, id);
      if (!row) {
        throw new HttpError(404, 'Clip not found.', 'clip_not_found');
      }
      const body = (req.body ?? {}) as { volume?: unknown };
      if (typeof body.volume !== 'number' && typeof body.volume !== 'string') {
        throw new HttpError(400, 'Invalid volume (0 to 300).', 'invalid_volume');
      }
      const volume = parseVolume(String(body.volume));
      db.prepare('UPDATE clips SET volume = ? WHERE id = ?').run(volume, id);
      res.json({ id, volume });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id/favorite', (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseClipId(req.params.id);
      const db = getDb(paths.databaseFile);
      const row = getClipById(db, id);
      if (!row) {
        throw new HttpError(404, 'Clip not found.', 'clip_not_found');
      }
      const body = (req.body ?? {}) as { is_favorite?: unknown };
      const requested =
        body.is_favorite === undefined
          ? row.is_favorite === 1 ? 0 : 1
          : parseBooleanish(body.is_favorite) ? 1 : 0;
      db.prepare('UPDATE clips SET is_favorite = ? WHERE id = ?').run(requested, id);
      res.json({ id, is_favorite: requested });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/stage-audio', (req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      try {
        const id = parseClipId(req.params.id);
        const db = getDb(paths.databaseFile);
        const row = getClipById(db, id);
        if (!row) {
          throw new HttpError(404, 'Clip not found.', 'clip_not_found');
        }
        if (row.clip_type === 'video') {
          throw new HttpError(400, 'Use stage-video for video clips.', 'clip_is_video');
        }
        assertClipPathsBelongToApp(paths, row);
        const response = await stageExistingAudio(
          paths,
          resolveStoredMediaPath(paths, row.audio_path),
          row.title,
        );
        res.json(response);
      } catch (err) {
        next(err);
      }
    })();
  });

  router.post('/:id/stage-video', (req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      try {
        const id = parseClipId(req.params.id);
        const db = getDb(paths.databaseFile);
        const row = getClipById(db, id);
        if (!row) {
          throw new HttpError(404, 'Clip not found.', 'clip_not_found');
        }
        if (row.clip_type !== 'video' || !row.video_path) {
          throw new HttpError(400, 'Clip is not a video overlay.', 'clip_is_audio');
        }
        assertClipPathsBelongToApp(paths, row);
        const response = await stageExistingVideo(
          paths,
          resolveStoredMediaPath(paths, row.video_path),
          row.title,
        );
        res.json(response);
      } catch (err) {
        next(err);
      }
    })();
  });

  router.delete('/:id', (req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      try {
        const id = parseClipId(req.params.id);
        const db = getDb(paths.databaseFile);
        const row = getClipById(db, id);
        if (!row) {
          throw new HttpError(404, 'Clip not found.', 'clip_not_found');
        }
        assertClipPathsBelongToApp(paths, row);
        const existingCommand = getChatCommandDtoByMedia(db, clipMediaRef(id));
        if (existingCommand) {
          await removeRewardConfigsRemoteForCommand(db, existingCommand.id);
          removeCommandIcons(paths, db, existingCommand.id);
        }
        deleteClipFiles(paths, row);
        deleteClipRecordWithDependents(db, id);
        res.json({ status: 'deleted', id });
      } catch (err) {
        next(err);
      }
    })();
  });

  return router;
}

function toClipDto(
  paths: ReturnType<typeof resolvePaths>,
  row: ClipListRow,
  categories: CategoryRef[],
  chatCommand: ChatCommandDto | null,
): ClipDto {
  return {
    id: row.id,
    title: row.title,
    clip_type: row.clip_type === 'video' ? 'video' : 'audio',
    category: { id: row.section_category_id, name: row.category_name },
    categories,
    tags: row.tags ?? '',
    ...clipThumbnailUrls(paths, row),
    volume: row.volume,
    audio_normalize: row.audio_normalize,
    audio_fade: row.audio_fade,
    is_favorite: row.is_favorite,
    created_at: row.created_at,
    video_orientation:
      row.clip_type === 'video'
        ? row.video_orientation === 'portrait'
          ? 'portrait'
          : 'landscape'
        : undefined,
    default_layout_area_id:
      row.clip_type === 'video' ? row.default_layout_area_id : undefined,
    stage_category_id: row.clip_type === 'video' ? row.stage_category_id : undefined,
    mirror: row.clip_type === 'video' ? row.mirror : undefined,
    loop: row.clip_type === 'video' ? row.loop : undefined,
    video_crop:
      row.clip_type === 'video'
        ? (parseVideoCropMeta(row.video_crop_meta) ?? null)
        : undefined,
    chat_command: chatCommand,
  };
}

function parseCategoryNames(body: Record<string, unknown>): string[] {
  const categoriesRaw = field(body, 'categories');
  if (categoriesRaw) {
    return parseTags(categoriesRaw);
  }
  const single = field(body, 'category');
  return single ? [single] : [];
}

function parseCategoryNamesFromJson(body: {
  category?: unknown;
  categories?: unknown;
}): string[] {
  if (Array.isArray(body.categories)) {
    return body.categories
      .filter((value): value is string => typeof value === 'string')
      .map((value) => value.trim())
      .filter(Boolean);
  }
  if (typeof body.categories === 'string') {
    return parseTags(body.categories);
  }
  if (typeof body.category === 'string' && body.category.trim()) {
    return [body.category.trim()];
  }
  return [];
}

function field(body: Record<string, unknown>, key: string): string {
  const v = body[key];
  if (Array.isArray(v)) return String(v[0] ?? '').trim();
  if (v === undefined || v === null) return '';
  return String(v).trim();
}

function parseClipId(raw: string | undefined): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) {
    throw new HttpError(400, 'Invalid clip ID.', 'invalid_id');
  }
  return id;
}

function compareCategoryName(a: string, b: string): number {
  try {
    return a.localeCompare(b, 'en', { sensitivity: 'base' });
  } catch {
    return a.localeCompare(b, undefined, { sensitivity: 'base' });
  }
}

function parseVolume(raw: string): number {
  if (!raw) return 75;
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new HttpError(400, 'Invalid volume (0 to 300).', 'invalid_volume');
  }
  return Math.max(0, Math.min(300, Math.round(value)));
}

function parseBooleanFlag(raw: string): boolean {
  return raw === '1' || raw.toLowerCase() === 'true';
}

function parseBooleanish(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') return parseBooleanFlag(value);
  return false;
}

function parseTags(raw: string): string[] {
  return raw
    .split(/[,\n;]/)
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function parseClipTypeField(raw: string): 'audio' | 'video' {
  return raw === 'video' ? 'video' : 'audio';
}

function parseVideoOrientationField(
  body: Record<string, unknown>,
  clipType: 'audio' | 'video',
): string | undefined {
  if (clipType !== 'video') return undefined;
  const raw = field(body, 'video_orientation');
  if (!raw) return undefined;
  const parsed = parseVideoOrientation(raw);
  if (!parsed) {
    throw new HttpError(400, 'Invalid video orientation.', 'invalid_video_orientation');
  }
  return parsed;
}

function parseClipDefaultLayoutAreaField(
  db: ReturnType<typeof getDb>,
  body: Record<string, unknown>,
  clipType: 'audio' | 'video',
  stageCategoryId?: number,
): number | null | undefined {
  if (clipType !== 'video') return undefined;
  if (!('default_layout_area_id' in body)) return undefined;
  const areaId = parseOptionalLayoutAreaId(body.default_layout_area_id);
  if (areaId != null) {
    assertLayoutAreaExists(db, areaId);
    const area = getLayoutAreaById(db, areaId);
    if (stageCategoryId != null && area?.stage_category_id !== stageCategoryId) {
      throw new HttpError(
        400,
        'Layout area does not belong to the clip stage category.',
        'layout_area_wrong_stage_category',
      );
    }
  }
  return areaId;
}

function parseClipStageCategoryField(
  db: ReturnType<typeof getDb>,
  body: Record<string, unknown>,
  clipType: 'audio' | 'video',
): number | undefined {
  if (clipType !== 'video') return undefined;
  if (!('stage_category_id' in body)) return undefined;
  const raw = Number(body.stage_category_id);
  if (!Number.isInteger(raw) || raw < 1) {
    throw new HttpError(400, 'Invalid stage category ID.', 'invalid_stage_category_id');
  }
  if (!getStageCategoryById(db, raw)) {
    throw new HttpError(400, 'Stage category not found.', 'stage_category_not_found');
  }
  return raw;
}

function parseClipMirrorField(
  body: Record<string, unknown>,
  clipType: 'audio' | 'video',
): number | undefined {
  if (clipType !== 'video') return undefined;
  if (!('mirror' in body)) return undefined;
  return parseBooleanish(body.mirror) ? 1 : 0;
}

function parseClipLoopField(
  body: Record<string, unknown>,
  clipType: 'audio' | 'video',
): number | undefined {
  if (clipType !== 'video') return undefined;
  if (!('loop' in body)) return undefined;
  return parseBooleanish(body.loop) ? 1 : 0;
}

function isValidSourceUrl(value: string): boolean {
  if (!value) return false;
  if (isValidYoutubeUrl(value)) return true;
  if (value.startsWith('local-file://')) return true;
  if (value.startsWith('existing-clip://')) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function toDownloadFilename(title: string): string {
  const safe = title
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 80);
  return safe || 'clip';
}
