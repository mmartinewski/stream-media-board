import type { Database as BetterDatabase } from 'better-sqlite3';
import type { ClipRow } from '../db/repositories/clips.js';
import {
  getLayoutAreaById,
  listLayoutAreas,
} from '../db/repositories/layoutAreas.js';
import {
  getStageCategoryById,
  resolveStageCategoryForClip,
} from '../db/repositories/stageCategories.js';
import { HttpError } from '../middleware/errorHandler.js';
import { resolveClipVideoOrientation } from './videoOrientation.js';
import type { LayoutAreaDto } from './layoutAreaTypes.js';
import { SYSTEM_LAYOUT_AREA } from './systemLayoutArea.js';

export function resolveLayoutAreaForClip(
  db: BetterDatabase,
  clip: ClipRow,
  requestedId: number | null | undefined,
): LayoutAreaDto {
  const category = resolveStageCategoryForClip(db, clip.stage_category_id);
  const id = resolveLayoutAreaId(db, clip, requestedId, category.id);
  if (id === 0) return SYSTEM_LAYOUT_AREA;
  const area = getLayoutAreaById(db, id);
  if (area && area.stage_category_id === category.id) return area;
  return SYSTEM_LAYOUT_AREA;
}

function resolveLayoutAreaId(
  db: BetterDatabase,
  clip: ClipRow,
  requestedId: number | null | undefined,
  stageCategoryId: number,
): number {
  if (Number.isInteger(requestedId) && requestedId! > 0) {
    const area = getLayoutAreaById(db, requestedId!);
    if (!area) {
      throw new HttpError(400, 'Layout area not found.', 'layout_area_not_found');
    }
    if (area.stage_category_id !== stageCategoryId) {
      throw new HttpError(
        400,
        'Layout area does not belong to the clip stage category.',
        'layout_area_wrong_stage_category',
      );
    }
    return area.id;
  }

  const clipDefault = clip.default_layout_area_id;
  if (Number.isInteger(clipDefault) && clipDefault! > 0) {
    const area = getLayoutAreaById(db, clipDefault!);
    if (area && area.stage_category_id === stageCategoryId) return area.id;
  }

  const orientation = resolveClipVideoOrientation(
    clip.video_orientation,
    clip.video_width,
    clip.video_height,
  );
  const category = getStageCategoryById(db, stageCategoryId);
  const mappedId =
    orientation === 'portrait'
      ? category?.portrait_area_id
      : category?.landscape_area_id;
  if (mappedId) {
    const area = getLayoutAreaById(db, mappedId);
    if (area && area.stage_category_id === stageCategoryId) return area.id;
  }

  const areas = listLayoutAreas(db, stageCategoryId);
  const fullscreen = areas.find((a) => a.is_fullscreen === 1);
  if (fullscreen) return fullscreen.id;
  if (areas[0]) return areas[0].id;

  return 0;
}
