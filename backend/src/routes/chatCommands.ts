import { Router, type NextFunction, type Request, type Response } from 'express';
import { resolvePaths } from '../config/paths.js';
import { getDb } from '../db/connection.js';
import {
  getChatCommandDtoById,
  listChatCommandClipIds,
  listChatCommandGifKeys,
  listChatCommands,
  type ChatCommandMediaRef,
} from '../db/repositories/chatCommands.js';
import { getClipById, listClipsForDashboard } from '../db/repositories/clips.js';
import { getMediaSearchCacheEntry, searchMediaSearchCache } from '../db/repositories/mediaSearchCache.js';
import { getTwitchIntegrationPublic } from '../db/repositories/twitchSettings.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  parseMediaSearchExternalId,
  parseMediaSearchProvider,
} from '../services/giphyClient.js';
import {
  createChatCommandForMedia,
  deleteChatCommandById,
  gifMediaRef,
  parseChatCommandInput,
  updateChatCommandById,
} from '../services/chatCommandService.js';
import {
  getChatCommandListenerStatus,
} from '../services/chatCommandListener.js';
import {
  cancelPendingRedemption,
  getRewardsSettings,
  parseChannelPointsRewardField,
  prepareRewardCleanupForCommandMutation,
  reconcilePendingRedemptions,
  removeRewardConfigsRemoteForCommand,
  removeWildcardRewardRemote,
  saveChannelPointsRewardForCommand,
  saveWildcardChannelPointsReward,
  syncAllRewardsWithTwitch,
  syncCommandRewardsWithTwitch,
  updatePaidLoopClipDuration,
  validatePaidLoopClipDuration,
} from '../services/twitchRewardService.js';
import { listPendingRedemptions } from '../db/repositories/twitchRewards.js';
import { listChatActivity } from '../db/repositories/chatActivity.js';
import {
  parseBitsPowerUpField,
  savePowerUpForCommand,
  syncAllPowerUpsWithTwitch,
} from '../services/twitchPowerUpService.js';
import { commandIconsMultipart } from '../middleware/multipart.js';
import {
  getCommandIconPath,
  getIconsForCommand,
  parseCommandIconSize,
  removeCommandIcons,
  saveCommandIcons,
} from '../services/chatCommandIconService.js';
import {
  cancelPaidQueueItem,
  enqueuePendingSpecificRedemptions,
  getQueueState,
  reconcileQueueRedemptionStatuses,
} from '../services/playbackCoordinator.js';

const MEDIA_OPTIONS_LIMIT = 50;

export function chatCommandsRouter(): Router {
  const router = Router();
  const paths = resolvePaths();

  router.get('/', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      res.json({ commands: listChatCommands(db, search) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/status', (_req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      res.json({
        twitch: getTwitchIntegrationPublic(db),
        listener: getChatCommandListenerStatus(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/media-options', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const kind = req.query.kind === 'gif' ? 'gif' : 'clip';
      const query = typeof req.query.q === 'string' ? req.query.q : '';

      if (kind === 'clip') {
        const used = listChatCommandClipIds(db);
        const seen = new Set<number>();
        const options: Array<Record<string, unknown>> = [];
        for (const row of listClipsForDashboard(db, query.trim() || undefined)) {
          if (used.has(row.id) || seen.has(row.id)) continue;
          seen.add(row.id);
          options.push({
            media_type: 'clip',
            clip_id: row.id,
            gif_provider: null,
            gif_external_id: null,
            title: row.title,
            clip_type: row.clip_type === 'video' ? 'video' : 'audio',
            media_kind: null,
          });
          if (options.length >= MEDIA_OPTIONS_LIMIT) break;
        }
        res.json({ options });
        return;
      }

      const used = listChatCommandGifKeys(db);
      const options: Array<Record<string, unknown>> = [];
      const { rows } = searchMediaSearchCache(db, query, 0, 200);
      for (const row of rows) {
        if (used.has(`${row.provider}:${row.external_id}`)) continue;
        options.push({
          media_type: 'gif',
          clip_id: null,
          gif_provider: row.provider,
          gif_external_id: row.external_id,
          title: row.title,
          clip_type: null,
          media_kind: row.media_kind,
        });
        if (options.length >= MEDIA_OPTIONS_LIMIT) break;
      }
      res.json({ options });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', (req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      try {
        const db = getDb(paths.databaseFile);
        const body = (req.body ?? {}) as {
          media?: {
            type?: unknown;
            clip_id?: unknown;
            gif_provider?: unknown;
            gif_external_id?: unknown;
          };
          command?: unknown;
          enabled?: unknown;
          auto_generate?: unknown;
          channel_points_reward?: unknown;
          bits_power_up?: unknown;
        };
        const media = parseMediaRef(db, body.media);
        const input = parseChatCommandInput({
          action: 'save',
          command: body.command,
          enabled: body.enabled,
          auto_generate: body.auto_generate,
        });
        if (!input || input.action !== 'save') {
          throw new HttpError(400, 'Chat command is required.', 'invalid_chat_command');
        }
        const rewardInput = parseChannelPointsRewardField(
          body as Record<string, unknown>,
        );
        const powerUpInput = parseBitsPowerUpField(body as Record<string, unknown>);
        const saved = db.transaction(() => {
          const created = createChatCommandForMedia(db, media, input);
          if (rewardInput) {
            saveChannelPointsRewardForCommand(db, created.id, rewardInput);
          }
          if (powerUpInput) {
            savePowerUpForCommand(db, created.id, powerUpInput);
          }
          return getChatCommandDtoById(db, created.id) ?? created;
        })();
        await syncCommandRewardsWithTwitch(db, saved.id);
        res.status(201).json({
          command: getChatCommandDtoById(db, saved.id) ?? saved,
        });
      } catch (err) {
        next(err);
      }
    })();
  });

  router.patch('/:id', (req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      try {
        const id = parseCommandId(req.params.id);
        const db = getDb(paths.databaseFile);
        const body = (req.body ?? {}) as {
          command?: unknown;
          enabled?: unknown;
          channel_points_reward?: unknown;
          bits_power_up?: unknown;
        };
        const existing = getChatCommandDtoById(db, id);
        if (!existing) {
          throw new HttpError(404, 'Chat command not found.', 'chat_command_not_found');
        }
        const rewardInput = parseChannelPointsRewardField(
          body as Record<string, unknown>,
        );
        const powerUpInput = parseBitsPowerUpField(body as Record<string, unknown>);
        await prepareRewardCleanupForCommandMutation(
          db,
          existing.id,
          undefined,
          rewardInput,
          powerUpInput,
        );
        const updated = db.transaction(() => {
          updateChatCommandById(db, id, body);
          if (rewardInput) {
            saveChannelPointsRewardForCommand(db, id, rewardInput);
          }
          if (powerUpInput) {
            savePowerUpForCommand(db, id, powerUpInput);
          }
          return getChatCommandDtoById(db, id) ?? existing;
        })();
        await syncCommandRewardsWithTwitch(db, updated.id);
        res.json({ command: getChatCommandDtoById(db, updated.id) ?? updated });
      } catch (err) {
        next(err);
      }
    })();
  });

  router.delete('/:id', (req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      try {
        const id = parseCommandId(req.params.id);
        const db = getDb(paths.databaseFile);
        const existing = getChatCommandDtoById(db, id);
        if (!existing) {
          throw new HttpError(404, 'Chat command not found.', 'chat_command_not_found');
        }
        await removeRewardConfigsRemoteForCommand(db, id);
        removeCommandIcons(paths, db, id);
        db.transaction(() => deleteChatCommandById(db, id))();
        res.json({ status: 'deleted', id });
      } catch (err) {
        next(err);
      }
    })();
  });

  router.get('/rewards/settings', (_req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      res.json(getRewardsSettings(db));
    } catch (err) {
      next(err);
    }
  });

  router.put('/rewards/settings', (req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      try {
        const db = getDb(paths.databaseFile);
        const body = (req.body ?? {}) as {
          wildcard_reward?: unknown;
          paid_loop_clip_duration_seconds?: unknown;
        };
        const hasDuration = 'paid_loop_clip_duration_seconds' in body;
        if (hasDuration) {
          validatePaidLoopClipDuration(body.paid_loop_clip_duration_seconds);
        }
        const input = parseChannelPointsRewardField(
          body as Record<string, unknown>,
          'wildcard_reward',
        );
        if (input) {
          if (input.action === 'remove') {
            await removeWildcardRewardRemote(db);
          }
          db.transaction(() => {
            saveWildcardChannelPointsReward(db, input);
            if (hasDuration) {
              updatePaidLoopClipDuration(db, body.paid_loop_clip_duration_seconds);
            }
          })();
          if (input.action === 'save') {
            try {
              await syncAllRewardsWithTwitch(db);
            } catch {
              /* Sync errors are stored in the settings summary. */
            }
          }
        } else if (hasDuration) {
          updatePaidLoopClipDuration(db, body.paid_loop_clip_duration_seconds);
        }
        res.json(getRewardsSettings(db));
      } catch (err) {
        next(err);
      }
    })();
  });

  router.post('/rewards/resync', (_req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      try {
        const db = getDb(paths.databaseFile);
        let firstError: unknown = null;
        try {
          await syncAllRewardsWithTwitch(db);
        } catch (err) {
          firstError = err;
        }
        try {
          await syncAllPowerUpsWithTwitch(db);
        } catch (err) {
          if (!firstError) firstError = err;
        }
        if (firstError) throw firstError;
        res.json(getRewardsSettings(db));
      } catch (err) {
        next(err);
      }
    })();
  });

  router.get('/redemptions/pending', (_req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      res.json({ redemptions: listPendingRedemptions(db) });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/redemptions/reconcile',
    (_req: Request, res: Response, next: NextFunction) => {
      void (async () => {
        try {
          const db = getDb(paths.databaseFile);
          await reconcileQueueRedemptionStatuses(db);
          const result = await reconcilePendingRedemptions(db);
          enqueuePendingSpecificRedemptions(db);
          res.json({ added: result.added, redemptions: result.pending });
        } catch (err) {
          next(err);
        }
      })();
    },
  );

  router.get('/activity', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const limitRaw = Number(req.query.limit ?? 30);
      res.json({
        activity: listChatActivity(
          db,
          Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 30,
        ),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/icons', (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseCommandId(req.params.id);
      const db = getDb(paths.databaseFile);
      if (!getChatCommandDtoById(db, id)) {
        throw new HttpError(404, 'Chat command not found.', 'chat_command_not_found');
      }
      res.json({ icons: getIconsForCommand(db, id) });
    } catch (err) {
      next(err);
    }
  });

  router.put(
    '/:id/icons',
    commandIconsMultipart.fields([
      { name: 'icon_28', maxCount: 1 },
      { name: 'icon_56', maxCount: 1 },
      { name: 'icon_112', maxCount: 1 },
    ]),
    (req: Request, res: Response, next: NextFunction) => {
      void (async () => {
        try {
          const id = parseCommandId(req.params.id);
          const db = getDb(paths.databaseFile);
          const files = req.files as
            | Record<string, Express.Multer.File[]>
            | undefined;
          const buffer28 = files?.icon_28?.[0]?.buffer;
          const buffer56 = files?.icon_56?.[0]?.buffer;
          const buffer112 = files?.icon_112?.[0]?.buffer;
          const icons = await saveCommandIcons(db, paths, id, {
            28: buffer28,
            56: buffer56,
            112: buffer112,
          });
          res.json({
            icons,
            command: getChatCommandDtoById(db, id) ?? null,
          });
        } catch (err) {
          next(err);
        }
      })();
    },
  );

  router.get(
    '/icons/:commandId/:size',
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const commandId = parseCommandId(req.params.commandId);
        const size = parseCommandIconSize(req.params.size);
        const db = getDb(paths.databaseFile);
        const filePath = getCommandIconPath(db, paths, commandId, size);
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
        res.sendFile(filePath);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/queue', (_req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      res.json(getQueueState(db));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/queue/:id/cancel',
    (req: Request, res: Response, next: NextFunction) => {
      void (async () => {
        try {
          const id = parseCommandId(req.params.id);
          const db = getDb(paths.databaseFile);
          const item = await cancelPaidQueueItem(db, id);
          res.json({ item });
        } catch (err) {
          next(err);
        }
      })();
    },
  );

  router.post(
    '/redemptions/:id/cancel',
    (req: Request, res: Response, next: NextFunction) => {
      void (async () => {
        try {
          const id = parseCommandId(req.params.id);
          const db = getDb(paths.databaseFile);
          const redemption = await cancelPendingRedemption(db, id);
          res.json({ redemption });
        } catch (err) {
          next(err);
        }
      })();
    },
  );

  return router;
}

function parseCommandId(raw: string | undefined): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) {
    throw new HttpError(400, 'Invalid chat command ID.', 'invalid_chat_command_id');
  }
  return id;
}

function parseMediaRef(
  db: ReturnType<typeof getDb>,
  raw:
    | {
        type?: unknown;
        clip_id?: unknown;
        gif_provider?: unknown;
        gif_external_id?: unknown;
      }
    | undefined,
): ChatCommandMediaRef {
  if (!raw || typeof raw !== 'object') {
    throw new HttpError(400, 'Media is required.', 'invalid_chat_command_media');
  }
  if (raw.type === 'clip') {
    const id = Number(raw.clip_id);
    if (!Number.isInteger(id) || id < 1) {
      throw new HttpError(400, 'Invalid clip ID.', 'invalid_chat_command_media');
    }
    if (!getClipById(db, id)) {
      throw new HttpError(404, 'Clip not found.', 'clip_not_found');
    }
    return { type: 'clip', id };
  }
  if (raw.type === 'gif') {
    const provider = parseMediaSearchProvider(raw.gif_provider);
    const externalId = parseMediaSearchExternalId(provider, raw.gif_external_id);
    if (!getMediaSearchCacheEntry(db, provider, externalId)) {
      throw new HttpError(404, 'Cached GIF not found.', 'media_cache_not_found');
    }
    return gifMediaRef(provider, externalId);
  }
  throw new HttpError(400, 'Invalid media type.', 'invalid_chat_command_media');
}
