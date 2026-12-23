import type { Database as BetterDatabase } from 'better-sqlite3';
import { HttpError } from '../../middleware/errorHandler.js';
import {
  DEFAULT_STAGE_CATEGORY_KEY,
  DEFAULT_STAGE_FADE_MS,
  MAX_STAGE_FADE_MS,
  type StageCategoryDto,
  type StageCategoryInput,
  type StageCategoryPatch,
} from '../../services/stageCategoryTypes.js';

interface StageCategoryRow {
  id: number;
  key: string;
  name: string;
  color: string;
  sort_order: number;
  is_default: number;
  fade_in_ms: number;
  fade_out_ms: number;
  landscape_area_id: number | null;
  portrait_area_id: number | null;
  created_at: string;
}

const CATEGORY_COLORS = [
  '#22c55e',
  '#38bdf8',
  '#a78bfa',
  '#fb7185',
  '#f59e0b',
  '#2dd4bf',
  '#f472b6',
  '#94a3b8',
];

export function ensureStageCategoriesSchema(db: BetterDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS stage_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#64748b',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 0,
      fade_in_ms INTEGER NOT NULL DEFAULT 400,
      fade_out_ms INTEGER NOT NULL DEFAULT 400,
      landscape_area_id INTEGER,
      portrait_area_id INTEGER,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const existingDefault = db
    .prepare('SELECT id FROM stage_categories WHERE is_default = 1 LIMIT 1')
    .get() as { id: number } | undefined;
  if (!existingDefault) {
    const keyTaken = db
      .prepare('SELECT id FROM stage_categories WHERE key = ?')
      .get(DEFAULT_STAGE_CATEGORY_KEY) as { id: number } | undefined;
    if (keyTaken) {
      db.prepare('UPDATE stage_categories SET is_default = 1 WHERE id = ?').run(keyTaken.id);
    } else {
      db.prepare(
        `INSERT INTO stage_categories
          (key, name, color, sort_order, is_default, fade_in_ms, fade_out_ms)
         VALUES (?, 'Default', '#64748b', 0, 1, ?, ?)`,
      ).run(DEFAULT_STAGE_CATEGORY_KEY, DEFAULT_STAGE_FADE_MS, DEFAULT_STAGE_FADE_MS);
    }
  }
}

export function listStageCategories(db: BetterDatabase): StageCategoryDto[] {
  const rows = db
    .prepare(
      `SELECT * FROM stage_categories
       ORDER BY is_default DESC, sort_order ASC, name COLLATE NOCASE ASC`,
    )
    .all() as StageCategoryRow[];
  return rows.map(rowToDto);
}

export function getDefaultStageCategory(db: BetterDatabase): StageCategoryDto {
  const row = db
    .prepare('SELECT * FROM stage_categories WHERE is_default = 1 LIMIT 1')
    .get() as StageCategoryRow | undefined;
  if (!row) {
    throw new HttpError(500, 'Default stage category is missing.', 'stage_category_default_missing');
  }
  return rowToDto(row);
}

export function getStageCategoryById(
  db: BetterDatabase,
  id: number,
): StageCategoryDto | undefined {
  const row = db.prepare('SELECT * FROM stage_categories WHERE id = ?').get(id) as
    | StageCategoryRow
    | undefined;
  return row ? rowToDto(row) : undefined;
}

export function getStageCategoryByKey(
  db: BetterDatabase,
  key: string,
): StageCategoryDto | undefined {
  const row = db.prepare('SELECT * FROM stage_categories WHERE key = ?').get(key) as
    | StageCategoryRow
    | undefined;
  return row ? rowToDto(row) : undefined;
}

/** Resolve a stored clip category, always falling back to the built-in default. */
export function resolveStageCategoryForClip(
  db: BetterDatabase,
  stageCategoryId: number | null | undefined,
): StageCategoryDto {
  if (Number.isInteger(stageCategoryId) && (stageCategoryId ?? 0) > 0) {
    const category = getStageCategoryById(db, stageCategoryId!);
    if (category) return category;
  }
  return getDefaultStageCategory(db);
}

export function createStageCategory(
  db: BetterDatabase,
  input: StageCategoryInput,
): StageCategoryDto {
  const name = normalizeName(input.name);
  const source = input.copy_from_id
    ? getStageCategoryById(db, input.copy_from_id)
    : getDefaultStageCategory(db);
  if (!source) {
    throw new HttpError(400, 'Source stage category not found.', 'stage_category_source_not_found');
  }

  const run = db.transaction(() => {
    const count = (
      db.prepare('SELECT COUNT(*) AS n FROM stage_categories').get() as { n: number }
    ).n;
    const maxOrder = (
      db
        .prepare('SELECT COALESCE(MAX(sort_order), 0) AS n FROM stage_categories')
        .get() as { n: number }
    ).n;
    const color = CATEGORY_COLORS[count % CATEGORY_COLORS.length] ?? '#22c55e';
    const key = uniqueStageCategoryKey(db, name);
    const result = db
      .prepare(
        `INSERT INTO stage_categories
          (key, name, color, sort_order, is_default, fade_in_ms, fade_out_ms)
         VALUES (?, ?, ?, ?, 0, 0, 0)`,
      )
      .run(key, name, color, maxOrder + 10);
    const categoryId = Number(result.lastInsertRowid);

    const sourceAreas = db
      .prepare(
        `SELECT id, name, sort_order, anchor_vertical, anchor_horizontal,
                margin_top, margin_right, margin_bottom, margin_left,
                max_width_percent, max_height_percent, is_fullscreen
         FROM layout_areas WHERE stage_category_id = ?
         ORDER BY sort_order ASC, name COLLATE NOCASE ASC`,
      )
      .all(source.id) as Array<{
      id: number;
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
    }>;

    const areaIdMap = new Map<number, number>();
    const insertArea = db.prepare(
      `INSERT INTO layout_areas (
        stage_category_id, name, sort_order, anchor_vertical, anchor_horizontal,
        margin_top, margin_right, margin_bottom, margin_left,
        max_width_percent, max_height_percent, is_fullscreen
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const area of sourceAreas) {
      const inserted = insertArea.run(
        categoryId,
        area.name,
        area.sort_order,
        area.anchor_vertical,
        area.anchor_horizontal,
        area.margin_top,
        area.margin_right,
        area.margin_bottom,
        area.margin_left,
        area.max_width_percent,
        area.max_height_percent,
        area.is_fullscreen,
      );
      areaIdMap.set(area.id, Number(inserted.lastInsertRowid));
    }
    const fallbackAreaId = areaIdMap.values().next().value as number | undefined;
    const landscapeId = source.landscape_area_id
      ? areaIdMap.get(source.landscape_area_id) ?? fallbackAreaId ?? null
      : fallbackAreaId ?? null;
    const portraitId = source.portrait_area_id
      ? areaIdMap.get(source.portrait_area_id) ?? fallbackAreaId ?? null
      : fallbackAreaId ?? null;
    db.prepare(
      `UPDATE stage_categories
       SET landscape_area_id = ?, portrait_area_id = ?
       WHERE id = ?`,
    ).run(landscapeId, portraitId, categoryId);
    return categoryId;
  });

  const id = run();
  const created = getStageCategoryById(db, id);
  if (!created) {
    throw new HttpError(500, 'Failed to create stage category.', 'stage_category_create_failed');
  }
  return created;
}

export function updateStageCategory(
  db: BetterDatabase,
  id: number,
  patch: StageCategoryPatch,
): StageCategoryDto {
  const current = getStageCategoryById(db, id);
  if (!current) {
    throw new HttpError(404, 'Stage category not found.', 'stage_category_not_found');
  }
  const next = { ...current };
  if (patch.name !== undefined) next.name = normalizeName(patch.name);
  if (patch.color !== undefined) next.color = normalizeColor(patch.color);
  if (patch.fade_in_ms !== undefined) next.fade_in_ms = normalizeFadeMs(patch.fade_in_ms);
  if (patch.fade_out_ms !== undefined) next.fade_out_ms = normalizeFadeMs(patch.fade_out_ms);
  if (patch.landscape_area_id !== undefined) {
    next.landscape_area_id = assertAreaInCategory(db, id, patch.landscape_area_id);
  }
  if (patch.portrait_area_id !== undefined) {
    next.portrait_area_id = assertAreaInCategory(db, id, patch.portrait_area_id);
  }

  db.prepare(
    `UPDATE stage_categories SET
      name = ?, color = ?, fade_in_ms = ?, fade_out_ms = ?,
      landscape_area_id = ?, portrait_area_id = ?
     WHERE id = ?`,
  ).run(
    next.name,
    next.color,
    next.fade_in_ms,
    next.fade_out_ms,
    next.landscape_area_id,
    next.portrait_area_id,
    id,
  );
  return getStageCategoryById(db, id)!;
}

export function deleteStageCategory(db: BetterDatabase, id: number): void {
  const category = getStageCategoryById(db, id);
  if (!category) {
    throw new HttpError(404, 'Stage category not found.', 'stage_category_not_found');
  }
  if (category.is_default === 1) {
    throw new HttpError(
      409,
      'The default stage category cannot be deleted.',
      'stage_category_default',
    );
  }
  const defaultCategory = getDefaultStageCategory(db);
  const run = db.transaction(() => {
    db.prepare(
      `UPDATE clips
       SET stage_category_id = ?, default_layout_area_id = NULL
       WHERE stage_category_id = ?`,
    ).run(defaultCategory.id, id);
    db.prepare('DELETE FROM layout_areas WHERE stage_category_id = ?').run(id);
    db.prepare('DELETE FROM stage_categories WHERE id = ?').run(id);
  });
  run();
}

export function stageCategoryAreaBelongsTo(
  db: BetterDatabase,
  categoryId: number,
  areaId: number,
): boolean {
  const row = db
    .prepare('SELECT 1 AS ok FROM layout_areas WHERE id = ? AND stage_category_id = ?')
    .get(areaId, categoryId) as { ok: number } | undefined;
  return Boolean(row);
}

function assertAreaInCategory(
  db: BetterDatabase,
  categoryId: number,
  areaId: number | null,
): number | null {
  if (areaId === null) return null;
  if (!Number.isInteger(areaId) || areaId < 1) {
    throw new HttpError(400, 'Invalid layout area ID.', 'invalid_layout_area_id');
  }
  if (!stageCategoryAreaBelongsTo(db, categoryId, areaId)) {
    throw new HttpError(
      400,
      'Layout area does not belong to this stage category.',
      'layout_area_wrong_stage_category',
    );
  }
  return areaId;
}

function normalizeName(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new HttpError(400, 'Stage category name is required.', 'stage_category_name_required');
  }
  const name = raw.trim().replace(/\s+/g, ' ');
  if (!name) {
    throw new HttpError(400, 'Stage category name is required.', 'stage_category_name_required');
  }
  if (name.length > 80) {
    throw new HttpError(
      400,
      'Stage category name must be at most 80 characters.',
      'stage_category_name_too_long',
    );
  }
  return name;
}

function normalizeColor(raw: unknown): string {
  if (typeof raw !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
    throw new HttpError(
      400,
      'Stage category color must be a #rrggbb value.',
      'invalid_stage_category_color',
    );
  }
  return raw.trim().toLowerCase();
}

function normalizeFadeMs(raw: unknown): number {
  const value = typeof raw === 'string' ? Number(raw) : raw;
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > MAX_STAGE_FADE_MS
  ) {
    throw new HttpError(
      400,
      `Fade duration must be an integer between 0 and ${MAX_STAGE_FADE_MS} ms.`,
      'invalid_stage_fade',
    );
  }
  return value;
}

function uniqueStageCategoryKey(db: BetterDatabase, name: string): string {
  const base =
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'stage';
  let key = base;
  let suffix = 2;
  while (db.prepare('SELECT 1 AS ok FROM stage_categories WHERE key = ?').get(key)) {
    key = `${base}-${suffix++}`;
  }
  return key;
}

function rowToDto(row: StageCategoryRow): StageCategoryDto {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    color: row.color,
    sort_order: row.sort_order,
    is_default: row.is_default,
    fade_in_ms: row.fade_in_ms,
    fade_out_ms: row.fade_out_ms,
    landscape_area_id: row.landscape_area_id,
    portrait_area_id: row.portrait_area_id,
    created_at: row.created_at,
  };
}
