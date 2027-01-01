import { existsSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';
import { Router, type Request, type Response, type NextFunction } from 'express';
import type { AppPaths } from '../config/paths.js';
import { getDb } from '../db/connection.js';
import { getStageCategoryByKey } from '../db/repositories/stageCategories.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  browserSourceClientCount,
  browserSourceClientCountByMode,
  browserSourceStageClientCounts,
  getActiveTodoListId,
  publishBrowserSourceEvent,
  subscribeBrowserSource,
} from '../services/browserSourceHub.js';
import { DEFAULT_STAGE_CATEGORY_KEY } from '../services/stageCategoryTypes.js';
import { parseBrowserSourceMode } from '../services/videoOrientation.js';
import { ackPaidPlayback } from '../services/playbackCoordinator.js';

const TEST_MEDIA_FILENAME = '15.0-23.0.mp4';

export function browserSourceRouter(paths: AppPaths): Router {
  const router = Router();

  router.get('/events', (req: Request, res: Response, next: NextFunction) => {
    try {
      const mode = parseBrowserSourceMode(req.query.mode);
      let stageCategoryKey: string | null = null;
      if (mode === 'stage') {
        const raw = req.query.category;
        stageCategoryKey =
          typeof raw === 'string' && raw.trim()
            ? raw.trim()
            : DEFAULT_STAGE_CATEGORY_KEY;
        const db = getDb(paths.databaseFile);
        if (!getStageCategoryByKey(db, stageCategoryKey)) {
          throw new HttpError(
            404,
            'Stage category not found. Check the category parameter in the OBS URL.',
            'stage_category_not_found',
          );
        }
      }
      subscribeBrowserSource(res, mode, stageCategoryKey);
      req.socket.setTimeout(0);
    } catch (err) {
      next(err);
    }
  });

  router.get('/status', (_req, res) => {
    res.json({
      connected_clients: browserSourceClientCount(),
      clients_by_mode: browserSourceClientCountByMode(),
      clients_by_stage_category: browserSourceStageClientCounts(),
      active_todo_list_id: getActiveTodoListId(),
      test_media_filename: TEST_MEDIA_FILENAME,
      overlay_path: '/overlay/browser',
      overlay_paths: {
        universal: '/overlay/browser?mode=universal',
        audio: '/overlay/browser?mode=audio',
        landscape: '/overlay/browser?mode=landscape',
        portrait: '/overlay/browser?mode=portrait',
        stage: '/overlay/browser?mode=stage',
        cue: '/overlay/cue',
      },
    });
  });

  router.post('/playback/:token/:phase', (req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      try {
        const token = String(req.params.token ?? '');
        const phase = String(req.params.phase ?? '');
        if (!/^[a-f0-9]{64}$/.test(token)) {
          throw new HttpError(404, 'Playback item not found.', 'playback_token_not_found');
        }
        if (phase !== 'started' && phase !== 'completed' && phase !== 'failed') {
          throw new HttpError(400, 'Invalid playback acknowledgment phase.', 'invalid_playback_phase');
        }
        const db = getDb(paths.databaseFile);
        const result = await ackPaidPlayback(db, token, phase);
        res.json({ ok: true, ...result });
      } catch (err) {
        next(err);
      }
    })();
  });

  router.post('/test', (_req, res, next: NextFunction) => {
    try {
      const mediaUrl = buildMediaUrl(TEST_MEDIA_FILENAME);
      assertMediaFile(paths, TEST_MEDIA_FILENAME);
      publishBrowserSourceEvent({ type: 'play', mediaUrl });
      res.json({
        status: 'triggered',
        media_url: mediaUrl,
        connected_clients: browserSourceClientCount(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/media/:filename', (req: Request, res: Response, next: NextFunction) => {
    try {
      const filename = parseMediaFilename(req.params.filename);
      const filePath = assertMediaFile(paths, filename);
      res.sendFile(filePath);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

function buildMediaUrl(filename: string): string {
  return `/api/browser-source/media/${encodeURIComponent(filename)}`;
}

function parseMediaFilename(raw: string | undefined): string {
  const filename = typeof raw === 'string' ? basename(raw.trim()) : '';
  if (!filename || filename !== raw?.trim() || !/^[\w.\-()]+$/.test(filename)) {
    throw new HttpError(400, 'Invalid media filename.', 'invalid_filename');
  }
  return filename;
}

function assertMediaFile(paths: AppPaths, filename: string): string {
  const mediaRoot = resolve(paths.mediaFiles);
  const filePath = resolve(join(mediaRoot, filename));
  if (
    filePath !== mediaRoot &&
    !filePath.startsWith(mediaRoot + sep)
  ) {
    throw new HttpError(400, 'Invalid media path.', 'invalid_path');
  }
  if (!existsSync(filePath)) {
    throw new HttpError(404, `Media file not found: ${filename}`, 'media_not_found');
  }
  return filePath;
}
