import { Router, type Request, type Response, type NextFunction } from 'express';
import type { AppPaths } from '../config/paths.js';
import { getDb } from '../db/connection.js';
import { parseOptionalLayoutAreaId } from '../db/repositories/layoutAreas.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  playClipUnpaid,
  stopAllPlaybackCoordinated,
} from '../services/playbackCoordinator.js';

export function playRouter(paths: AppPaths): Router {
  const router = Router();

  router.post('/stop', (req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      try {
        const db = getDb(paths.databaseFile);
        const body = (req.body ?? {}) as { confirm_paid_stop?: unknown };
        const result = await stopAllPlaybackCoordinated(
          paths,
          db,
          body.confirm_paid_stop === true,
        );
        res.json({ playback: 'browser_source', ...result });
      } catch (err) {
        next(err);
      }
    })();
  });

  router.post('/:id/play', (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseClipIdParam(req.params.id);
      const db = getDb(paths.databaseFile);
      const body = (req.body ?? {}) as { layout_area_id?: unknown };
      const requestedLayoutAreaId = parseOptionalLayoutAreaId(body.layout_area_id);
      const result = playClipUnpaid(paths, db, id, requestedLayoutAreaId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

function parseClipIdParam(raw: string | undefined): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) {
    throw new HttpError(400, 'Invalid clip ID.', 'invalid_id');
  }
  return id;
}
