import { Router, type NextFunction, type Request, type Response } from 'express';
import { resolvePaths } from '../config/paths.js';
import { getDb } from '../db/connection.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  ensureContentFont,
  getContentFontBySlug,
  getContentFontFile,
  listContentFonts,
  readContentFontCss,
} from '../services/contentFonts.js';

export function contentFontsRouter(): Router {
  const router = Router();
  const paths = resolvePaths();

  router.get('/', (_req: Request, res: Response) => {
    const db = getDb(paths.databaseFile);
    res.json({ fonts: listContentFonts(db) });
  });

  router.post('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const body = (req.body ?? {}) as { family?: unknown };
      const font = await ensureContentFont(db, paths, body.family);
      res.status(201).json(font);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:slug/font.css', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const slug = req.params.slug ?? '';
      if (!getContentFontBySlug(db, slug)) {
        throw new HttpError(404, 'Font not found.', 'content_font_not_found');
      }
      const css = readContentFontCss(paths, slug);
      if (!css) throw new HttpError(404, 'Font not found.', 'content_font_not_found');
      res.setHeader('Content-Type', 'text/css; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.send(css);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:slug/:filename', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const file = getContentFontFile(
        db,
        paths,
        req.params.slug ?? '',
        req.params.filename ?? '',
      );
      if (!file) throw new HttpError(404, 'Font file not found.', 'content_font_file_not_found');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.sendFile(file);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
