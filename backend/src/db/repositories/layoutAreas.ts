import type { Database as BetterDatabase } from 'better-sqlite3';
import { HttpError } from '../../middleware/errorHandler.js';
import type { LayoutAreaDto, LayoutAreaInput } from '../../services/layoutAreaTypes.js';
import {
  getDefaultStageCategory,
  getStageCategoryById,
  stageCategoryAreaBelongsTo,
} from './stageCategories.js';

interface LayoutAreaRow {
  id: number;
  stage_category_id: number;
  name: string;
  sort_order: number;
  anchor_vertical: string;
  anchor_horizontal: string;
  margin_top: number;
  margin_right: number;
  margin_bottom: number;
  margin_left: number;
  max_width_percent: number;
  max_height_percent: number;
  is_fullscreen: number;
  created_at: string;
}

const SEED_AREAS: Array<Omit<LayoutAreaInput, 'stage_category_id'>> = [
  {
    name: 'Top right',
    sort_order: 10,
    anchor_vertical: 'top',
    anchor_horizontal: 'right',
    margin_top: 5,
    margin_right: 5,
    max_width_percent: 35,
    max_height_percent: 45,
  },
  {
    name: 'Center',
    sort_order: 20,
    anchor_vertical: 'middle',
    anchor_horizontal: 'center',
    max_width_percent: 80,
    max_height_percent: 80,
  },
  {
    name: 'Fullscreen',
    sort_order: 30,
    anchor_vertical: 'middle',
    anchor_horizontal: 'center',
    max_width_percent: 100,
    max_height_percent: 100,
    is_fullscreen: 1,
  },
];

const AREA_COLUMNS = `name, sort_order, anchor_vertical, anchor_horizontal,
  margin_top, margin_right, margin_bottom, margin_left,
  max_width_percent, max_height_percent, is_fullscreen`;

export function ensureLayoutAreasSchema(db: BetterDatabase): void {
  const existing = db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'layout_areas'`)
    .get() as { name: string } | undefined;
  if (!existing) {
    createLayoutAreasTable(db);
    return;
  }

  const columns = db.prepare('PRAGMA table_info(layout_areas)').all() as Array<{ name: string }>;
  if (columns.some((column) => column.name === 'stage_category_id')) {
    return;
  }

  // Legacy table had a global UNIQUE(name) and no stage category ownership.
  // Rebuild it so names such as "Fullscreen" can exist once per category.
  const defaultCategory = getDefaultStageCategory(db);
  const run = db.transaction(() => {
    db.exec('ALTER TABLE layout_areas RENAME TO layout_areas_legacy');
    createLayoutAreasTable(db);
    db.prepare(
      `INSERT INTO layout_areas (
        id, stage_category_id, ${AREA_COLUMNS}, created_at
      )
      SELECT id, ?, ${AREA_COLUMNS}, created_at FROM layout_areas_legacy`,
    ).run(defaultCategory.id);
    db.exec('DROP TABLE layout_areas_legacy');
  });
  run();
}

function createLayoutAreasTable(db: BetterDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS layout_areas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      stage_category_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      anchor_vertical TEXT NOT NULL CHECK (anchor_vertical IN ('top', 'middle', 'bottom')),
      anchor_horizontal TEXT NOT NULL CHECK (anchor_horizontal IN ('left', 'center', 'right')),
      margin_top REAL NOT NULL DEFAULT 0,
      margin_right REAL NOT NULL DEFAULT 0,
      margin_bottom REAL NOT NULL DEFAULT 0,
      margin_left REAL NOT NULL DEFAULT 0,
      max_width_percent REAL NOT NULL DEFAULT 100,
      max_height_percent REAL NOT NULL DEFAULT 100,
      is_fullscreen INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (stage_category_id, name)
    );
  `);
}

export function seedLayoutAreasIfEmpty(db: BetterDatabase): void {
  const category = getDefaultStageCategory(db);
  const count = (
    db
      .prepare('SELECT COUNT(*) AS n FROM layout_areas WHERE stage_category_id = ?')
      .get(category.id) as { n: number }
  ).n;
  if (count > 0) return;

  for (const seed of SEED_AREAS) {
    insertLayoutArea(db, { ...seed, stage_category_id: category.id });
  }

  const topRight = db
    .prepare(
      'SELECT id FROM layout_areas WHERE stage_category_id = ? AND name = ?',
    )
    .get(category.id, 'Top right') as { id: number } | undefined;
  if (topRight) {
    db.prepare(
      `UPDATE stage_categories
       SET landscape_area_id = COALESCE(landscape_area_id, ?),
           portrait_area_id = COALESCE(portrait_area_id, ?)
       WHERE id = ?`,
    ).run(topRight.id, topRight.id, category.id);
  }
}

/** Copy any legacy global mappings into the default stage category. */
export function migrateLegacyLayoutSettings(db: BetterDatabase): void {
  const category = getDefaultStageCategory(db);
  if (category.landscape_area_id == null) {
    const legacy = readLegacyAreaSetting(db, 'layout_area_id_landscape');
    if (legacy && stageCategoryAreaBelongsTo(db, category.id, legacy)) {
      db.prepare('UPDATE stage_categories SET landscape_area_id = ? WHERE id = ?').run(
        legacy,
        category.id,
      );
    }
  }
  if (category.portrait_area_id == null) {
    const legacy = readLegacyAreaSetting(db, 'layout_area_id_portrait');
    if (legacy && stageCategoryAreaBelongsTo(db, category.id, legacy)) {
      db.prepare('UPDATE stage_categories SET portrait_area_id = ? WHERE id = ?').run(
        legacy,
        category.id,
      );
    }
  }
}

function readLegacyAreaSetting(
  db: BetterDatabase,
  key: 'layout_area_id_landscape' | 'layout_area_id_portrait',
): number | null {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  if (!row) return null;
  const id = Number(row.value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export function restoreDefaultLayoutAreas(
  db: BetterDatabase,
  stageCategoryId?: number,
): void {
  const category = stageCategoryId
    ? getStageCategoryById(db, stageCategoryId)
    : getDefaultStageCategory(db);
  if (!category) {
    throw new HttpError(404, 'Stage category not found.', 'stage_category_not_found');
  }
  for (const seed of SEED_AREAS) {
    const existing = db
      .prepare('SELECT id FROM layout_areas WHERE stage_category_id = ? AND name = ?')
      .get(category.id, seed.name) as { id: number } | undefined;
    if (!existing) {
      insertLayoutArea(db, { ...seed, stage_category_id: category.id });
    }
  }
  const fallback = db
    .prepare(
      `SELECT id FROM layout_areas
       WHERE stage_category_id = ? AND name = 'Top right'`,
    )
    .get(category.id) as { id: number } | undefined;
  if (fallback) {
    db.prepare(
      `UPDATE stage_categories
       SET landscape_area_id = COALESCE(landscape_area_id, ?),
           portrait_area_id = COALESCE(portrait_area_id, ?)
       WHERE id = ?`,
    ).run(fallback.id, fallback.id, category.id);
  }
}

export function listLayoutAreas(
  db: BetterDatabase,
  stageCategoryId?: number,
): LayoutAreaDto[] {
  const rows = stageCategoryId
    ? (db
        .prepare(
          `SELECT * FROM layout_areas WHERE stage_category_id = ?
           ORDER BY sort_order ASC, name COLLATE NOCASE ASC`,
        )
        .all(stageCategoryId) as LayoutAreaRow[])
    : (db
        .prepare(
          `SELECT * FROM layout_areas
           ORDER BY stage_category_id ASC, sort_order ASC, name COLLATE NOCASE ASC`,
        )
        .all() as LayoutAreaRow[]);
  return rows.map(rowToDto);
}

export function getLayoutAreaById(
  db: BetterDatabase,
  id: number,
): LayoutAreaDto | undefined {
  const row = db.prepare('SELECT * FROM layout_areas WHERE id = ?').get(id) as
    | LayoutAreaRow
    | undefined;
  return row ? rowToDto(row) : undefined;
}

export function countLayoutAreas(db: BetterDatabase, stageCategoryId?: number): number {
  if (stageCategoryId) {
    return (
      db
        .prepare('SELECT COUNT(*) AS n FROM layout_areas WHERE stage_category_id = ?')
        .get(stageCategoryId) as { n: number }
    ).n;
  }
  return (db.prepare('SELECT COUNT(*) AS n FROM layout_areas').get() as { n: number }).n;
}

export function createLayoutArea(
  db: BetterDatabase,
  input: LayoutAreaInput,
): LayoutAreaDto {
  const normalized = normalizeInput(db, input);
  let id: number;
  try {
    const result = db
      .prepare(
        `INSERT INTO layout_areas (stage_category_id, ${AREA_COLUMNS})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        normalized.stage_category_id,
        normalized.name,
        normalized.sort_order,
        normalized.anchor_vertical,
        normalized.anchor_horizontal,
        normalized.margin_top,
        normalized.margin_right,
        normalized.margin_bottom,
        normalized.margin_left,
        normalized.max_width_percent,
        normalized.max_height_percent,
        normalized.is_fullscreen,
      );
    id = Number(result.lastInsertRowid);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new HttpError(
        409,
        'An area with this name already exists in the stage category.',
        'layout_area_name_duplicate',
      );
    }
    throw err;
  }
  const created = getLayoutAreaById(db, id);
  if (!created) {
    throw new HttpError(500, 'Failed to create layout area.', 'layout_area_create_failed');
  }
  return created;
}

export function updateLayoutArea(
  db: BetterDatabase,
  id: number,
  input: LayoutAreaInput,
): LayoutAreaDto {
  const existing = getLayoutAreaById(db, id);
  if (!existing) {
    throw new HttpError(404, 'Layout area not found.', 'layout_area_not_found');
  }
  const normalized = normalizeInput(db, {
    ...input,
    stage_category_id: existing.stage_category_id,
  });
  try {
    db.prepare(
      `UPDATE layout_areas SET
        name = ?, sort_order = ?, anchor_vertical = ?, anchor_horizontal = ?,
        margin_top = ?, margin_right = ?, margin_bottom = ?, margin_left = ?,
        max_width_percent = ?, max_height_percent = ?, is_fullscreen = ?
       WHERE id = ?`,
    ).run(
      normalized.name,
      normalized.sort_order,
      normalized.anchor_vertical,
      normalized.anchor_horizontal,
      normalized.margin_top,
      normalized.margin_right,
      normalized.margin_bottom,
      normalized.margin_left,
      normalized.max_width_percent,
      normalized.max_height_percent,
      normalized.is_fullscreen,
      id,
    );
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new HttpError(
        409,
        'An area with this name already exists in the stage category.',
        'layout_area_name_duplicate',
      );
    }
    throw err;
  }
  const updated = getLayoutAreaById(db, id);
  if (!updated) {
    throw new HttpError(500, 'Failed to update layout area.', 'layout_area_update_failed');
  }
  return updated;
}

export function deleteLayoutArea(db: BetterDatabase, id: number): void {
  const area = getLayoutAreaById(db, id);
  if (!area) {
    throw new HttpError(404, 'Layout area not found.', 'layout_area_not_found');
  }
  if (countLayoutAreas(db, area.stage_category_id) <= 1) {
    throw new HttpError(
      409,
      'At least one layout area is required per stage category.',
      'layout_area_last',
    );
  }
  db.prepare(
    `UPDATE stage_categories
     SET landscape_area_id = CASE WHEN landscape_area_id = ? THEN NULL ELSE landscape_area_id END,
         portrait_area_id = CASE WHEN portrait_area_id = ? THEN NULL ELSE portrait_area_id END
     WHERE id = ?`,
  ).run(id, id, area.stage_category_id);
  db.prepare('UPDATE clips SET default_layout_area_id = NULL WHERE default_layout_area_id = ?').run(
    id,
  );
  db.prepare('DELETE FROM layout_areas WHERE id = ?').run(id);
}

function insertLayoutArea(db: BetterDatabase, input: LayoutAreaInput): void {
  const normalized = normalizeInput(db, input);
  db.prepare(
    `INSERT INTO layout_areas (stage_category_id, ${AREA_COLUMNS})
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    normalized.stage_category_id,
    normalized.name,
    normalized.sort_order,
    normalized.anchor_vertical,
    normalized.anchor_horizontal,
    normalized.margin_top,
    normalized.margin_right,
    normalized.margin_bottom,
    normalized.margin_left,
    normalized.max_width_percent,
    normalized.max_height_percent,
    normalized.is_fullscreen,
  );
}

function normalizeInput(
  db: BetterDatabase,
  input: LayoutAreaInput,
): Required<LayoutAreaInput> {
  const name = input.name.trim();
  if (!name) {
    throw new HttpError(400, 'Area name is required.', 'layout_area_name_required');
  }
  const stageCategoryId = Number(input.stage_category_id);
  if (!Number.isInteger(stageCategoryId) || stageCategoryId < 1) {
    throw new HttpError(
      400,
      'A stage category is required for each layout area.',
      'layout_area_stage_category_required',
    );
  }
  if (!getStageCategoryById(db, stageCategoryId)) {
    throw new HttpError(400, 'Stage category not found.', 'stage_category_not_found');
  }
  const isFullscreen = input.is_fullscreen === 1 ? 1 : 0;
  return {
    stage_category_id: stageCategoryId,
    name,
    sort_order: Number.isFinite(input.sort_order) ? Math.round(input.sort_order!) : 0,
    anchor_vertical: parseAnchorVertical(input.anchor_vertical),
    anchor_horizontal: parseAnchorHorizontal(input.anchor_horizontal),
    margin_top: clampPercent(input.margin_top ?? 0),
    margin_right: clampPercent(input.margin_right ?? 0),
    margin_bottom: clampPercent(input.margin_bottom ?? 0),
    margin_left: clampPercent(input.margin_left ?? 0),
    max_width_percent: isFullscreen ? 100 : clampPercent(input.max_width_percent ?? 100),
    max_height_percent: isFullscreen ? 100 : clampPercent(input.max_height_percent ?? 100),
    is_fullscreen: isFullscreen,
  };
}

function parseAnchorVertical(value: unknown): 'top' | 'middle' | 'bottom' {
  if (value === 'top' || value === 'middle' || value === 'bottom') return value;
  throw new HttpError(400, 'Invalid anchor_vertical.', 'invalid_anchor_vertical');
}

function parseAnchorHorizontal(value: unknown): 'left' | 'center' | 'right' {
  if (value === 'left' || value === 'center' || value === 'right') return value;
  throw new HttpError(400, 'Invalid anchor_horizontal.', 'invalid_anchor_horizontal');
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    err instanceof Error &&
    /UNIQUE constraint failed/i.test(err.message)
  );
}

function rowToDto(row: LayoutAreaRow): LayoutAreaDto {
  return {
    id: row.id,
    stage_category_id: row.stage_category_id,
    name: row.name,
    sort_order: row.sort_order,
    anchor_vertical: row.anchor_vertical as LayoutAreaDto['anchor_vertical'],
    anchor_horizontal: row.anchor_horizontal as LayoutAreaDto['anchor_horizontal'],
    margin_top: row.margin_top,
    margin_right: row.margin_right,
    margin_bottom: row.margin_bottom,
    margin_left: row.margin_left,
    max_width_percent: row.max_width_percent,
    max_height_percent: row.max_height_percent,
    is_fullscreen: row.is_fullscreen,
    created_at: row.created_at,
  };
}

export function parseOptionalLayoutAreaId(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) {
    throw new HttpError(400, 'Invalid layout area ID.', 'invalid_layout_area_id');
  }
  return id;
}

export function assertLayoutAreaExists(db: BetterDatabase, id: number): void {
  if (!getLayoutAreaById(db, id)) {
    throw new HttpError(404, 'Layout area not found.', 'layout_area_not_found');
  }
}

export function getLayoutAreaIdSetting(
  db: BetterDatabase,
  key: 'layout_area_id_landscape' | 'layout_area_id_portrait',
  stageCategoryId?: number,
): number | null {
  const category = stageCategoryId
    ? getStageCategoryById(db, stageCategoryId)
    : getDefaultStageCategory(db);
  if (!category) return null;
  const id =
    key === 'layout_area_id_portrait'
      ? category.portrait_area_id
      : category.landscape_area_id;
  if (id == null) return null;
  return getLayoutAreaById(db, id)?.stage_category_id === category.id ? id : null;
}

export function setLayoutAreaIdSetting(
  db: BetterDatabase,
  key: 'layout_area_id_landscape' | 'layout_area_id_portrait',
  id: number | null,
  stageCategoryId?: number,
): void {
  const category = stageCategoryId
    ? getStageCategoryById(db, stageCategoryId)
    : getDefaultStageCategory(db);
  if (!category) {
    throw new HttpError(404, 'Stage category not found.', 'stage_category_not_found');
  }
  if (id !== null) {
    const area = getLayoutAreaById(db, id);
    if (!area) {
      throw new HttpError(400, 'Layout area not found.', 'layout_area_not_found');
    }
    if (area.stage_category_id !== category.id) {
      throw new HttpError(
        400,
        'Layout area does not belong to this stage category.',
        'layout_area_wrong_stage_category',
      );
    }
  }
  const column = key === 'layout_area_id_portrait' ? 'portrait_area_id' : 'landscape_area_id';
  db.prepare(`UPDATE stage_categories SET ${column} = ? WHERE id = ?`).run(id, category.id);
}
