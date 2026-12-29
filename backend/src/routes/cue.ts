import { existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import type { AppPaths } from '../config/paths.js';
import { getDb } from '../db/connection.js';
import {
  clearCueCustomSound,
  getCueCustomSound,
  getCueVolume,
  setCueCustomSound,
  setCueVolume,
  type CueCustomSoundMeta,
} from '../db/repositories/settings.js';
import { HttpError } from '../middleware/errorHandler.js';
import { cueSoundMultipart } from '../middleware/multipart.js';
import {
  browserSourceClientCountByMode,
  publishBrowserSourceCueConfig,
  publishBrowserSourceCueTest,
} from '../services/browserSourceHub.js';

const DEFAULT_CUE_SOUND_URL = '/sounds/cue-ding.wav';
const CUSTOM_PREFIX = 'custom-';
const ALLOWED_AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.wav',
  '.ogg',
  '.m4a',
  '.aac',
  '.opus',
  '.webm',
]);

const MIME_TO_EXTENSION: Record<string, string> = {
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/wave': '.wav',
  'audio/ogg': '.ogg',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/aac': '.aac',
  'audio/opus': '.opus',
  'audio/webm': '.webm',
};

const EXTENSION_TO_MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.opus': 'audio/ogg',
  '.webm': 'audio/webm',
};

interface CueConfigResponse {
  volume: number;
  default_sound_url: string;
  active_sound_url: string;
  custom_sound: {
    url: string;
    original_name: string;
    mime_type: string;
    updated_at: string;
  } | null;
  cue_page_path: string;
}

export function cueRouter(paths: AppPaths): Router {
  const router = Router();

  const buildConfig = (): CueConfigResponse => {
    const db = getDb(paths.databaseFile);
    const volume = getCueVolume(db);
    const meta = getCueCustomSound(db);
    const customFile = meta ? resolveCueFilePath(paths, meta.filename) : null;
    const hasCustom = Boolean(meta && customFile && existsSync(customFile));
    const customUrl =
      meta && hasCustom
        ? `/api/cue/sound?v=${encodeURIComponent(meta.updatedAt)}`
        : null;
    return {
      volume,
      default_sound_url: DEFAULT_CUE_SOUND_URL,
      active_sound_url: customUrl ?? DEFAULT_CUE_SOUND_URL,
      custom_sound:
        meta && customUrl
          ? {
              url: customUrl,
              original_name: meta.originalName,
              mime_type: meta.mimeType,
              updated_at: meta.updatedAt,
            }
          : null,
      cue_page_path: '/overlay/cue',
    };
  };

  const broadcastConfig = (config: CueConfigResponse): void => {
    publishBrowserSourceCueConfig({
      volume: config.volume,
      soundUrl: config.active_sound_url,
      customSoundName: config.custom_sound?.original_name ?? null,
    });
  };

  router.get('/', (_req: Request, res: Response, next: NextFunction) => {
    try {
      res.json(buildConfig());
    } catch (err) {
      next(err);
    }
  });

  router.put('/settings', (req: Request, res: Response, next: NextFunction) => {
    try {
      const raw = (req.body ?? {}) as { volume?: unknown };
      const value = Number(raw.volume);
      if (!Number.isFinite(value)) {
        throw new HttpError(400, 'volume must be a number from 0 to 100.', 'invalid_payload');
      }
      const db = getDb(paths.databaseFile);
      setCueVolume(db, value);
      const config = buildConfig();
      broadcastConfig(config);
      res.json(config);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/sound',
    cueSoundMultipart.single('sound'),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const file = req.file;
        if (!file?.buffer?.length) {
          throw new HttpError(400, 'Sound file is required.', 'missing_sound_file');
        }
        const originalName = file.originalname || 'cue-sound';
        const ext = resolveUploadExtension(originalName, file.mimetype);
        if (!ext) {
          throw new HttpError(
            400,
            'Unsupported audio format. Use MP3, WAV, OGG, M4A, AAC, OPUS or WebM.',
            'invalid_sound_file',
          );
        }

        mkdirSync(paths.mediaCue, { recursive: true });
        removeCustomCueFiles(paths);
        const filename = `${CUSTOM_PREFIX}${Date.now()}${ext}`;
        const target = resolveCueFilePath(paths, filename);
        writeFileSync(target, file.buffer);

        const meta: CueCustomSoundMeta = {
          filename,
          originalName,
          mimeType: file.mimetype || EXTENSION_TO_MIME[ext] || 'audio/mpeg',
          updatedAt: new Date().toISOString(),
        };
        const db = getDb(paths.databaseFile);
        setCueCustomSound(db, meta);
        const config = buildConfig();
        broadcastConfig(config);
        res.json(config);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete('/sound', (_req: Request, res: Response, next: NextFunction) => {
    try {
      removeCustomCueFiles(paths);
      const db = getDb(paths.databaseFile);
      clearCueCustomSound(db);
      const config = buildConfig();
      broadcastConfig(config);
      res.json(config);
    } catch (err) {
      next(err);
    }
  });

  router.get('/sound', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const meta = getCueCustomSound(db);
      if (!meta) {
        throw new HttpError(404, 'No custom cue sound imported.', 'cue_sound_missing');
      }
      const filePath = resolveCueFilePath(paths, meta.filename);
      if (!existsSync(filePath)) {
        throw new HttpError(404, 'Cue sound file not found.', 'cue_sound_missing');
      }
      const ext = extname(meta.filename).toLowerCase();
      res.setHeader(
        'Content-Type',
        meta.mimeType && meta.mimeType.startsWith('audio/')
          ? meta.mimeType
          : EXTENSION_TO_MIME[ext] || 'application/octet-stream',
      );
      res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
      res.sendFile(filePath);
    } catch (err) {
      next(err);
    }
  });

  router.post('/test', (_req: Request, res: Response, next: NextFunction) => {
    try {
      const connected = publishBrowserSourceCueTest();
      res.json({
        status: 'triggered',
        connected_cue_clients: connected ?? browserSourceClientCountByMode().cue,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

function resolveUploadExtension(originalName: string, mimeType: string | undefined): string | null {
  const mime = (mimeType ?? '').toLowerCase().split(';')[0]?.trim() ?? '';
  const ext = extname(originalName).toLowerCase();
  if (ALLOWED_AUDIO_EXTENSIONS.has(ext)) return ext;
  if (mime && MIME_TO_EXTENSION[mime]) return MIME_TO_EXTENSION[mime];
  if (mime.startsWith('audio/')) return '.mp3';
  return null;
}

function resolveCueFilePath(paths: AppPaths, filename: string): string {
  const root = resolve(paths.mediaCue);
  const filePath = resolve(join(root, filename));
  if (filePath !== root && !filePath.startsWith(root + sep)) {
    throw new HttpError(400, 'Invalid cue sound path.', 'invalid_path');
  }
  return filePath;
}

function removeCustomCueFiles(paths: AppPaths): void {
  if (!existsSync(paths.mediaCue)) return;
  for (const entry of readdirSync(paths.mediaCue)) {
    if (!entry.startsWith(CUSTOM_PREFIX)) continue;
    try {
      unlinkSync(join(paths.mediaCue, entry));
    } catch {
      /* noop */
    }
  }
}
