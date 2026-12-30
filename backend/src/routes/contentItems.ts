import { unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import sharp from 'sharp';
import { resolvePaths } from '../config/paths.js';
import { getDb } from '../db/connection.js';
import {
  createContentItem,
  deleteContentItem,
  duplicateContentItem,
  getContentBackgroundFile,
  getContentItemById,
  getPanelIdsShowingContent,
  listContentItems,
  parseContentItemBody,
  removeBackgroundFile,
  setContentBackground,
  updateContentItem,
} from '../db/repositories/contentPanels.js';
import { HttpError } from '../middleware/errorHandler.js';
import { contentBackgroundMultipart } from '../middleware/multipart.js';
import {
  broadcastContentPanel,
  broadcastPanelsShowingContent,
} from '../services/contentPanelBroadcast.js';
import { ensureContentFont } from '../services/contentFonts.js';

const IMAGE_EXT: Record<string, string> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
};

function parseId(raw: string | undefined): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) {
    throw new HttpError(400, 'Invalid content ID.', 'invalid_content_id');
  }
  return id;
}

export function contentItemsRouter(): Router {
  const router = Router();
  const paths = resolvePaths();

  router.get('/', (_req: Request, res: Response) => {
    const db = getDb(paths.databaseFile);
    res.json({ items: listContentItems(db) });
  });

  router.get('/:id', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const item = getContentItemById(db, parseId(req.params.id));
      if (!item) throw new HttpError(404, 'Content item not found.', 'content_not_found');
      res.json(item);
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const input = parseContentItemBody(req.body);
      for (const font of new Set(input.layers.map((layer) => layer.font_family))) {
        await ensureContentFont(db, paths, font);
      }
      res.status(201).json(createContentItem(db, input));
    } catch (err) {
      next(err);
    }
  });

  router.put('/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const id = parseId(req.params.id);
      if (!getContentItemById(db, id)) {
        throw new HttpError(404, 'Content item not found.', 'content_not_found');
      }
      const input = parseContentItemBody(req.body);
      for (const font of new Set(input.layers.map((layer) => layer.font_family))) {
        await ensureContentFont(db, paths, font);
      }
      const updated = updateContentItem(db, id, input);
      broadcastPanelsShowingContent(db, id);
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const id = parseId(req.params.id);
      const background = getContentBackgroundFile(db, paths, id);
      const affectedPanels = getPanelIdsShowingContent(db, id);
      deleteContentItem(db, id);
      if (background) removeBackgroundFile(paths, background.filename);
      for (const panel of affectedPanels) broadcastContentPanel(db, panel.key);
      res.json({ status: 'deleted', id });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/duplicate', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      res.status(201).json(duplicateContentItem(db, paths, parseId(req.params.id)));
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/background', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const background = getContentBackgroundFile(db, paths, parseId(req.params.id));
      if (!background) throw new HttpError(404, 'Background not found.', 'content_background_not_found');
      res.sendFile(background.file);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/:id/background',
    contentBackgroundMultipart.single('background'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const db = getDb(paths.databaseFile);
        const id = parseId(req.params.id);
        const file = req.file;
        if (!file) {
          throw new HttpError(400, 'Background image required (<= 10 MB).', 'missing_background');
        }
        if (!getContentItemById(db, id)) {
          throw new HttpError(404, 'Content item not found.', 'content_not_found');
        }
        let format: string | undefined;
        try {
          const metadata = await sharp(file.buffer).metadata();
          format = metadata.format;
        } catch {
          throw new HttpError(400, 'Background must be a valid image.', 'invalid_background_image');
        }
        const ext = format ? IMAGE_EXT[format] : undefined;
        if (!ext) {
          throw new HttpError(400, 'Background must be a JPEG, PNG or WebP image.', 'invalid_background_format');
        }
        const previous = getContentBackgroundFile(db, paths, id);
        const filename = `content-${id}-${Date.now()}.${ext}`;
        const target = join(paths.mediaContentBackgrounds, filename);
        writeFileSync(target, file.buffer);
        try {
          const version = String(Date.now());
          setContentBackground(db, id, filename, version);
        } catch (err) {
          try {
            unlinkSync(target);
          } catch {
            /* ignore */
          }
          throw err;
        }
        if (previous && previous.filename !== filename) removeBackgroundFile(paths, previous.filename);
        broadcastPanelsShowingContent(db, id);
        res.json(getContentItemById(db, id));
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete('/:id/background', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const id = parseId(req.params.id);
      if (!getContentItemById(db, id)) {
        throw new HttpError(404, 'Content item not found.', 'content_not_found');
      }
      const previous = getContentBackgroundFile(db, paths, id);
      setContentBackground(db, id, null, null);
      if (previous) removeBackgroundFile(paths, previous.filename);
      broadcastPanelsShowingContent(db, id);
      res.json(getContentItemById(db, id));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
