import { Router, type Request, type Response, type NextFunction } from 'express';
import { resolvePaths } from '../config/paths.js';
import { getDb } from '../db/connection.js';
import {
  createStageCategory,
  deleteStageCategory,
  getStageCategoryByKey,
  listStageCategories,
  updateStageCategory,
} from '../db/repositories/stageCategories.js';
import { HttpError } from '../middleware/errorHandler.js';
import { browserSourceStageClientCounts } from '../services/browserSourceHub.js';
import type {
  StageCategoryListDto,
  StageCategoryPatch,
} from '../services/stageCategoryTypes.js';

export function stageCategoriesRouter(): Router {
  const router = Router();
  const paths = resolvePaths();

  router.get('/', (_req: Request, res: Response) => {
    const db = getDb(paths.databaseFile);
    res.json({ categories: listWithCounts(db) });
  });

  router.get('/by-key/:key', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const key = String(req.params.key ?? '').trim();
      const category = key ? getStageCategoryByKey(db, key) : undefined;
      if (!category) {
        throw new HttpError(404, 'Stage category not found.', 'stage_category_not_found');
      }
      res.json(category);
    } catch (err) {
      next(err);
    }
  });

  router.post('/', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const body = (req.body ?? {}) as { name?: unknown; copy_from_id?: unknown };
      const copyFrom =
        body.copy_from_id === undefined || body.copy_from_id === null || body.copy_from_id === ''
          ? null
          : parsePositiveInt(body.copy_from_id, 'Invalid source stage category.');
      const created = createStageCategory(db, {
        name: typeof body.name === 'string' ? body.name : '',
        copy_from_id: copyFrom,
      });
      const dto = listWithCounts(db).find((category) => category.id === created.id) ?? created;
      res.status(201).json(dto);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const id = parsePositiveInt(req.params.id, 'Invalid stage category ID.');
      const body = (req.body ?? {}) as Record<string, unknown>;
      if ('key' in body) {
        throw new HttpError(
          400,
          'The stage category key is immutable because it identifies the OBS URL.',
          'stage_category_key_immutable',
        );
      }
      if ('is_default' in body) {
        throw new HttpError(400, 'is_default cannot be changed.', 'stage_category_default_immutable');
      }
      const patch: StageCategoryPatch = {};
      if ('name' in body) patch.name = body.name as string;
      if ('color' in body) patch.color = body.color as string;
      if ('fade_in_ms' in body) patch.fade_in_ms = body.fade_in_ms as number;
      if ('fade_out_ms' in body) patch.fade_out_ms = body.fade_out_ms as number;
      if ('landscape_area_id' in body) {
        patch.landscape_area_id = parseNullableId(body.landscape_area_id);
      }
      if ('portrait_area_id' in body) {
        patch.portrait_area_id = parseNullableId(body.portrait_area_id);
      }
      const updated = updateStageCategory(db, id, patch);
      const dto = listWithCounts(db).find((category) => category.id === updated.id) ?? updated;
      res.json(dto);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', (req: Request, res: Response, next: NextFunction) => {
    try {
      const db = getDb(paths.databaseFile);
      const id = parsePositiveInt(req.params.id, 'Invalid stage category ID.');
      deleteStageCategory(db, id);
      res.json({ status: 'deleted', id });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

function listWithCounts(db: ReturnType<typeof getDb>): StageCategoryListDto[] {
  const clients = browserSourceStageClientCounts();
  const areas = db
    .prepare(
      `SELECT stage_category_id, COUNT(*) AS n FROM layout_areas GROUP BY stage_category_id`,
    )
    .all() as Array<{ stage_category_id: number; n: number }>;
  const clips = db
    .prepare(
      `SELECT stage_category_id, COUNT(*) AS n FROM clips
       WHERE clip_type = 'video' AND stage_category_id IS NOT NULL
       GROUP BY stage_category_id`,
    )
    .all() as Array<{ stage_category_id: number; n: number }>;
  const areaCounts = new Map(areas.map((row) => [row.stage_category_id, row.n]));
  const clipCounts = new Map(clips.map((row) => [row.stage_category_id, row.n]));
  return listStageCategories(db).map((category) => ({
    ...category,
    area_count: areaCounts.get(category.id) ?? 0,
    clip_count: clipCounts.get(category.id) ?? 0,
    connected_clients: clients[category.key] ?? 0,
  }));
}

function parsePositiveInt(raw: unknown, message: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) {
    throw new HttpError(400, message, 'invalid_stage_category_id');
  }
  return id;
}

function parseNullableId(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  return parsePositiveInt(raw, 'Invalid layout area ID.');
}
