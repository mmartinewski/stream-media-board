import { Router, type NextFunction, type Request, type Response } from 'express';
import { resolvePaths } from '../config/paths.js';
import { getDb } from '../db/connection.js';
import {
  createContentPanel,
  deleteContentPanel,
  getPanelSnapshotByKey,
  listContentPanels,
  parseContentPanelBody,
  resolvePanelDefault,
  showContentOnPanel,
  updateContentPanel,
} from '../db/repositories/contentPanels.js';
import { HttpError } from '../middleware/errorHandler.js';
import { broadcastContentPanel } from '../services/contentPanelBroadcast.js';
import { subscribeContentPanel } from '../services/contentPanelHub.js';

function parseId(raw: string | undefined): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) {
    throw new HttpError(400, 'Invalid content panel ID.', 'invalid_content_panel_id');
  }
  return id;
}

function parseOptionalContentId(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) {
    throw new HttpError(400, 'Invalid content ID.', 'invalid_content_id');
  }
  return id;
}

export function contentPanelsRouter(): Router {
  const router = Router();
  const paths = resolvePaths();

  router.get('/', (_req: Request, res: Response) => {
    const db = getDb(paths.databaseFile);
    res.json({ panels: listContentPanels(db) });
  });

  router.post('/', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      res.status(201).json(createContentPanel(db, parseContentPanelBody(req.body)));
    } catch (err) {
      next(err);
    }
  });

  router.put('/:id', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const id = parseId(req.params.id);
      const panel = updateContentPanel(db, id, parseContentPanelBody(req.body));
      broadcastContentPanel(db, panel.key);
      res.json(panel);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const id = parseId(req.params.id);
      deleteContentPanel(db, id);
      res.json({ status: 'deleted', id });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/show', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const id = parseId(req.params.id);
      const body = (req.body ?? {}) as { content_id?: unknown };
      const panel = showContentOnPanel(db, id, parseOptionalContentId(body.content_id));
      broadcastContentPanel(db, panel.key);
      res.json(panel);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/reset-default', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const id = parseId(req.params.id);
      const panel = resolvePanelDefault(db, id);
      broadcastContentPanel(db, panel.key);
      res.json(panel);
    } catch (err) {
      next(err);
    }
  });

  router.get('/by-key/:key', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const snapshot = getPanelSnapshotByKey(db, req.params.key ?? '');
      if (!snapshot) {
        throw new HttpError(404, 'Content panel not found.', 'content_panel_not_found');
      }
      res.json(snapshot);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:key/events', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const key = req.params.key ?? '';
      const snapshot = getPanelSnapshotByKey(db, key);
      if (!snapshot) {
        throw new HttpError(404, 'Content panel not found.', 'content_panel_not_found');
      }
      subscribeContentPanel(snapshot.panel.id, key, res, snapshot);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
