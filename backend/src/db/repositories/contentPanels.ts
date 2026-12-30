import { copyFileSync, existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { Database as BetterDatabase } from 'better-sqlite3';
import type { AppPaths } from '../../config/paths.js';
import { HttpError } from '../../middleware/errorHandler.js';
import { contentPanelClientCount } from '../../services/contentPanelHub.js';
import {
  fontCssFamily,
  parseContentItemInput,
  parseContentLayers,
  parseContentName,
  parseContentPanelInput,
  parsePanelKeyFromName,
  parsePresetPanelMappings,
  type ContentFontRef,
  type ContentItemDto,
  type ContentItemInput,
  type ContentPanelDto,
  type ContentPanelInput,
  type ContentPanelOrigin,
  type ContentPanelSnapshot,
  type ContentTextLayer,
  type TwitchPresetContentPanelMapping,
} from '../../services/contentPanelTypes.js';

interface ContentItemRow {
  id: number;
  name: string;
  background_path: string | null;
  background_version: string | null;
  layers_json: string;
  created_at: string;
  updated_at: string;
}

interface ContentPanelRow {
  id: number;
  name: string;
  key: string;
  default_content_id: number | null;
  default_content_name: string | null;
  current_content_id: number | null;
  current_content_name: string | null;
  current_origin: ContentPanelOrigin | null;
  current_preset_id: number | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

interface PanelMappingRow {
  panel_id: number;
  content_id: number;
}

const PANEL_SELECT = `
  SELECT p.id, p.name, p.key, p.default_content_id,
         dc.name AS default_content_name,
         p.current_content_id, cc.name AS current_content_name,
         p.current_origin, p.current_preset_id, p.sort_order,
         p.created_at, p.updated_at
  FROM content_panels p
  LEFT JOIN content_items dc ON dc.id = p.default_content_id
  LEFT JOIN content_items cc ON cc.id = p.current_content_id
`;

function nowIso(): string {
  return new Date().toISOString();
}

export function ensureContentPanelsSchema(db: BetterDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS content_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      background_path TEXT,
      background_version TEXT,
      layers_json TEXT NOT NULL DEFAULT '[]',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS content_panels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      key TEXT NOT NULL UNIQUE,
      default_content_id INTEGER REFERENCES content_items(id) ON DELETE SET NULL,
      current_content_id INTEGER REFERENCES content_items(id) ON DELETE SET NULL,
      current_origin TEXT,
      current_preset_id INTEGER,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS twitch_preset_content_panels (
      preset_id INTEGER NOT NULL REFERENCES twitch_stream_presets(id) ON DELETE CASCADE,
      panel_id INTEGER NOT NULL REFERENCES content_panels(id) ON DELETE CASCADE,
      content_id INTEGER NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
      PRIMARY KEY (preset_id, panel_id)
    );

    CREATE INDEX IF NOT EXISTS idx_content_panels_current_content
      ON content_panels(current_content_id);
    CREATE INDEX IF NOT EXISTS idx_twitch_preset_content_panels_preset
      ON twitch_preset_content_panels(preset_id);
  `);
}

function parseLayers(raw: string): ContentTextLayer[] {
  try {
    return parseContentLayers(JSON.parse(raw));
  } catch {
    return [];
  }
}

function rowToItem(row: ContentItemRow): ContentItemDto {
  return {
    id: row.id,
    name: row.name,
    background_url: row.background_path
      ? `/api/content-items/${row.id}/background?v=${encodeURIComponent(row.background_version ?? '0')}`
      : null,
    background_version: row.background_version,
    layers: parseLayers(row.layers_json),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function rowToPanel(row: ContentPanelRow): ContentPanelDto {
  return {
    id: row.id,
    name: row.name,
    key: row.key,
    default_content_id: row.default_content_id,
    default_content_name: row.default_content_name,
    current_content_id: row.current_content_id,
    current_content_name: row.current_content_name,
    current_origin: row.current_origin,
    current_preset_id: row.current_preset_id,
    sort_order: row.sort_order,
    connected_clients: contentPanelClientCount(row.id),
    url_path: `/overlay/panel/${encodeURIComponent(row.key)}`,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

// ── Content library ────────────────────────────────────────────────────────

function getItemRow(db: BetterDatabase, id: number): ContentItemRow | null {
  return (
    (db.prepare('SELECT * FROM content_items WHERE id = ?').get(id) as ContentItemRow | undefined) ??
    null
  );
}

export function listContentItems(db: BetterDatabase): ContentItemDto[] {
  const rows = db
    .prepare('SELECT * FROM content_items ORDER BY name COLLATE NOCASE ASC, id ASC')
    .all() as ContentItemRow[];
  return rows.map(rowToItem);
}

export function getContentItemById(db: BetterDatabase, id: number): ContentItemDto | null {
  const row = getItemRow(db, id);
  return row ? rowToItem(row) : null;
}

function assertContentNameAvailable(db: BetterDatabase, name: string, exceptId?: number): void {
  const row = db
    .prepare('SELECT id FROM content_items WHERE name = ? COLLATE NOCASE')
    .get(name) as { id: number } | undefined;
  if (row && row.id !== exceptId) {
    throw new HttpError(409, `A content item named "${name}" already exists.`, 'content_name_taken');
  }
}

export function createContentItem(db: BetterDatabase, input: ContentItemInput): ContentItemDto {
  assertContentNameAvailable(db, input.name);
  const timestamp = nowIso();
  const result = db
    .prepare(
      `INSERT INTO content_items(name, layers_json, created_at, updated_at)
       VALUES (?, ?, ?, ?)`,
    )
    .run(input.name, JSON.stringify(input.layers), timestamp, timestamp);
  const created = getContentItemById(db, Number(result.lastInsertRowid));
  if (!created) throw new HttpError(500, 'Could not create content.', 'content_create_failed');
  return created;
}

export function parseContentItemBody(body: unknown): ContentItemInput {
  return parseContentItemInput(body);
}

export function updateContentItem(
  db: BetterDatabase,
  id: number,
  input: ContentItemInput,
): ContentItemDto {
  if (!getItemRow(db, id)) {
    throw new HttpError(404, 'Content item not found.', 'content_not_found');
  }
  assertContentNameAvailable(db, input.name, id);
  db.prepare(
    `UPDATE content_items SET name = ?, layers_json = ?, updated_at = ? WHERE id = ?`,
  ).run(input.name, JSON.stringify(input.layers), nowIso(), id);
  const updated = getContentItemById(db, id);
  if (!updated) throw new HttpError(500, 'Could not update content.', 'content_update_failed');
  return updated;
}

export function deleteContentItem(db: BetterDatabase, id: number): void {
  const result = db.prepare('DELETE FROM content_items WHERE id = ?').run(id);
  if (result.changes === 0) {
    throw new HttpError(404, 'Content item not found.', 'content_not_found');
  }
}

export function duplicateContentItem(
  db: BetterDatabase,
  paths: AppPaths,
  id: number,
): ContentItemDto {
  const source = getItemRow(db, id);
  if (!source) throw new HttpError(404, 'Content item not found.', 'content_not_found');
  let copyName = `${source.name} (copy)`;
  let index = 2;
  while (
    db.prepare('SELECT id FROM content_items WHERE name = ? COLLATE NOCASE').get(copyName)
  ) {
    copyName = `${source.name} (copy ${index})`;
    index += 1;
  }
  let copiedPath: string | null = null;
  const timestamp = nowIso();
  if (source.background_path) {
    const ext = source.background_path.slice(source.background_path.lastIndexOf('.'));
    copiedPath = `content-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
    const sourceFile = join(paths.mediaContentBackgrounds, source.background_path);
    if (existsSync(sourceFile)) {
      copyFileSync(sourceFile, join(paths.mediaContentBackgrounds, copiedPath));
    } else {
      copiedPath = null;
    }
  }
  const result = db
    .prepare(
      `INSERT INTO content_items(
         name, background_path, background_version, layers_json, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      copyName,
      copiedPath,
      copiedPath ? String(Date.now()) : null,
      source.layers_json,
      timestamp,
      timestamp,
    );
  const created = getContentItemById(db, Number(result.lastInsertRowid));
  if (!created) throw new HttpError(500, 'Could not duplicate content.', 'content_duplicate_failed');
  return created;
}

export function setContentBackground(
  db: BetterDatabase,
  id: number,
  filename: string | null,
  version: string | null,
): ContentItemDto {
  if (!getItemRow(db, id)) {
    throw new HttpError(404, 'Content item not found.', 'content_not_found');
  }
  db.prepare(
    `UPDATE content_items
     SET background_path = ?, background_version = ?, updated_at = ?
     WHERE id = ?`,
  ).run(filename, version, nowIso(), id);
  const updated = getContentItemById(db, id);
  if (!updated) throw new HttpError(500, 'Could not update background.', 'content_update_failed');
  return updated;
}

export function getContentBackgroundFile(
  db: BetterDatabase,
  paths: AppPaths,
  id: number,
): { file: string; filename: string } | null {
  const row = getItemRow(db, id);
  if (!row?.background_path) return null;
  const file = join(paths.mediaContentBackgrounds, row.background_path);
  return existsSync(file) ? { file, filename: row.background_path } : null;
}

export function removeBackgroundFile(paths: AppPaths, filename: string | null): void {
  if (!filename) return;
  try {
    unlinkSync(join(paths.mediaContentBackgrounds, filename));
  } catch {
    /* ignore */
  }
}

export function getPanelIdsShowingContent(
  db: BetterDatabase,
  contentId: number,
): Array<{ id: number; key: string }> {
  return db
    .prepare('SELECT id, key FROM content_panels WHERE current_content_id = ?')
    .all(contentId) as Array<{ id: number; key: string }>;
}

// ── Content panels ─────────────────────────────────────────────────────────

function getPanelRow(db: BetterDatabase, id: number): ContentPanelRow | null {
  return (
    (db.prepare(`${PANEL_SELECT} WHERE p.id = ?`).get(id) as ContentPanelRow | undefined) ?? null
  );
}

function getPanelRowByKey(db: BetterDatabase, key: string): ContentPanelRow | null {
  return (
    (db.prepare(`${PANEL_SELECT} WHERE p.key = ?`).get(key) as ContentPanelRow | undefined) ??
    null
  );
}

export function listContentPanels(db: BetterDatabase): ContentPanelDto[] {
  const rows = db
    .prepare(`${PANEL_SELECT} ORDER BY p.sort_order ASC, p.name COLLATE NOCASE ASC, p.id ASC`)
    .all() as ContentPanelRow[];
  return rows.map(rowToPanel);
}

export function getContentPanelById(db: BetterDatabase, id: number): ContentPanelDto | null {
  const row = getPanelRow(db, id);
  return row ? rowToPanel(row) : null;
}

export function getContentPanelByKey(db: BetterDatabase, key: string): ContentPanelDto | null {
  const row = getPanelRowByKey(db, key);
  return row ? rowToPanel(row) : null;
}

function assertPanelNameAvailable(db: BetterDatabase, name: string, exceptId?: number): void {
  const row = db
    .prepare('SELECT id FROM content_panels WHERE name = ? COLLATE NOCASE')
    .get(name) as { id: number } | undefined;
  if (row && row.id !== exceptId) {
    throw new HttpError(409, `A content panel named "${name}" already exists.`, 'content_panel_name_taken');
  }
}

function uniquePanelKey(db: BetterDatabase, name: string): string {
  const base = parsePanelKeyFromName(name);
  let key = base;
  let index = 2;
  while (db.prepare('SELECT id FROM content_panels WHERE key = ?').get(key)) {
    key = `${base}-${index}`;
    index += 1;
  }
  return key;
}

function assertContentExists(db: BetterDatabase, id: number | null): void {
  if (id == null) return;
  if (!getItemRow(db, id)) {
    throw new HttpError(400, 'Selected content does not exist.', 'content_not_found');
  }
}

export function parseContentPanelBody(body: unknown): ContentPanelInput {
  return parseContentPanelInput(body);
}

export function createContentPanel(db: BetterDatabase, input: ContentPanelInput): ContentPanelDto {
  assertPanelNameAvailable(db, input.name);
  assertContentExists(db, input.default_content_id);
  const max = db
    .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max FROM content_panels')
    .get() as { max: number };
  const sortOrder = input.sort_order || max.max + 10;
  const timestamp = nowIso();
  const result = db
    .prepare(
      `INSERT INTO content_panels(
         name, key, default_content_id, current_content_id, current_origin,
         sort_order, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.name,
      uniquePanelKey(db, input.name),
      input.default_content_id,
      input.default_content_id,
      input.default_content_id != null ? 'default' : null,
      sortOrder,
      timestamp,
      timestamp,
    );
  const created = getContentPanelById(db, Number(result.lastInsertRowid));
  if (!created) throw new HttpError(500, 'Could not create panel.', 'content_panel_create_failed');
  return created;
}

export function updateContentPanel(
  db: BetterDatabase,
  id: number,
  input: ContentPanelInput,
): ContentPanelDto {
  const existing = getPanelRow(db, id);
  if (!existing) throw new HttpError(404, 'Content panel not found.', 'content_panel_not_found');
  assertPanelNameAvailable(db, input.name, id);
  assertContentExists(db, input.default_content_id);

  const defaultChanged = existing.default_content_id !== input.default_content_id;
  const shouldFollowDefault = defaultChanged && (existing.current_origin === 'default' || existing.current_content_id == null);
  const nextCurrent = shouldFollowDefault ? input.default_content_id : existing.current_content_id;
  const nextOrigin = shouldFollowDefault
    ? input.default_content_id != null
      ? 'default'
      : null
    : existing.current_origin;
  const nextPreset = shouldFollowDefault ? null : existing.current_preset_id;

  db.prepare(
    `UPDATE content_panels
     SET name = ?, default_content_id = ?, current_content_id = ?, current_origin = ?,
         current_preset_id = ?, sort_order = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    input.name,
    input.default_content_id,
    nextCurrent,
    nextOrigin,
    nextPreset,
    input.sort_order || existing.sort_order,
    nowIso(),
    id,
  );
  const updated = getContentPanelById(db, id);
  if (!updated) throw new HttpError(500, 'Could not update panel.', 'content_panel_update_failed');
  return updated;
}

export function deleteContentPanel(db: BetterDatabase, id: number): void {
  const result = db.prepare('DELETE FROM content_panels WHERE id = ?').run(id);
  if (result.changes === 0) {
    throw new HttpError(404, 'Content panel not found.', 'content_panel_not_found');
  }
}

export function showContentOnPanel(
  db: BetterDatabase,
  panelId: number,
  contentId: number | null,
): ContentPanelDto {
  if (!getPanelRow(db, panelId)) {
    throw new HttpError(404, 'Content panel not found.', 'content_panel_not_found');
  }
  assertContentExists(db, contentId);
  db.prepare(
    `UPDATE content_panels
     SET current_content_id = ?, current_origin = ?, current_preset_id = NULL, updated_at = ?
     WHERE id = ?`,
  ).run(contentId, contentId != null ? 'manual' : null, nowIso(), panelId);
  const updated = getContentPanelById(db, panelId);
  if (!updated) throw new HttpError(500, 'Could not update panel.', 'content_panel_update_failed');
  return updated;
}

export function resolvePanelDefault(db: BetterDatabase, panelId: number): ContentPanelDto {
  const row = getPanelRow(db, panelId);
  if (!row) throw new HttpError(404, 'Content panel not found.', 'content_panel_not_found');
  db.prepare(
    `UPDATE content_panels
     SET current_content_id = ?, current_origin = ?, current_preset_id = NULL, updated_at = ?
     WHERE id = ?`,
  ).run(row.default_content_id, row.default_content_id != null ? 'default' : null, nowIso(), panelId);
  const updated = getContentPanelById(db, panelId);
  if (!updated) throw new HttpError(500, 'Could not update panel.', 'content_panel_update_failed');
  return updated;
}

// ── Twitch preset mappings and application ─────────────────────────────────

export function getPresetContentPanelMappings(
  db: BetterDatabase,
  presetId: number,
): TwitchPresetContentPanelMapping[] {
  return db
    .prepare(
      `SELECT panel_id, content_id
       FROM twitch_preset_content_panels
       WHERE preset_id = ?
       ORDER BY panel_id ASC`,
    )
    .all(presetId) as PanelMappingRow[];
}

export function setPresetContentPanelMappings(
  db: BetterDatabase,
  presetId: number,
  rawMappings: unknown,
): void {
  const mappings = parsePresetPanelMappings(rawMappings);
  for (const mapping of mappings) {
    const panel = db.prepare('SELECT id FROM content_panels WHERE id = ?').get(mapping.panel_id);
    if (!panel) {
      throw new HttpError(400, 'A selected content panel does not exist.', 'content_panel_not_found');
    }
    if (!getItemRow(db, mapping.content_id)) {
      throw new HttpError(400, 'A selected content item does not exist.', 'content_not_found');
    }
  }
  const replace = db.transaction(() => {
    db.prepare('DELETE FROM twitch_preset_content_panels WHERE preset_id = ?').run(presetId);
    const insert = db.prepare(
      `INSERT INTO twitch_preset_content_panels(preset_id, panel_id, content_id)
       VALUES (?, ?, ?)`,
    );
    for (const mapping of mappings) {
      insert.run(presetId, mapping.panel_id, mapping.content_id);
    }
  });
  replace();
}

export function duplicatePresetContentPanelMappings(
  db: BetterDatabase,
  sourcePresetId: number,
  targetPresetId: number,
): void {
  db.prepare(
    `INSERT INTO twitch_preset_content_panels(preset_id, panel_id, content_id)
     SELECT ?, panel_id, content_id
     FROM twitch_preset_content_panels
     WHERE preset_id = ?`,
  ).run(targetPresetId, sourcePresetId);
}

/**
 * Resolves every panel for the preset: explicit preset mapping wins, otherwise
 * the panel's own default content (which may be empty).
 */
export function applyContentPanelsForPreset(
  db: BetterDatabase,
  presetId: number,
): Array<{ id: number; key: string }> {
  const panels = db
    .prepare('SELECT id, key, default_content_id FROM content_panels ORDER BY id ASC')
    .all() as Array<{ id: number; key: string; default_content_id: number | null }>;
  const mappings = new Map(
    getPresetContentPanelMappings(db, presetId).map((row) => [row.panel_id, row.content_id]),
  );
  const timestamp = nowIso();
  const update = db.prepare(
    `UPDATE content_panels
     SET current_content_id = ?, current_origin = ?, current_preset_id = ?, updated_at = ?
     WHERE id = ?`,
  );
  const run = db.transaction(() => {
    for (const panel of panels) {
      const mapped = mappings.get(panel.id);
      const nextContent =
        mapped != null && getItemRow(db, mapped) ? mapped : panel.default_content_id;
      update.run(
        nextContent,
        nextContent != null ? 'preset' : null,
        presetId,
        timestamp,
        panel.id,
      );
    }
  });
  run();
  return panels.map((panel) => ({ id: panel.id, key: panel.key }));
}

// ── Overlay snapshots ──────────────────────────────────────────────────────

export function getPanelSnapshotByKey(
  db: BetterDatabase,
  key: string,
): ContentPanelSnapshot | null {
  const row = getPanelRowByKey(db, key);
  if (!row) return null;
  let content: ContentPanelSnapshot['content'] = null;
  let contentRevision = 'none';
  if (row.current_content_id != null) {
    const item = getItemRow(db, row.current_content_id);
    if (item) {
      contentRevision = `${item.id}:${item.updated_at}:${item.background_version ?? ''}`;
      const dto = rowToItem(item);
      const fonts = new Map<string, ContentFontRef>();
      const fontLookup = db.prepare(
        'SELECT family, slug FROM content_fonts WHERE family = ? COLLATE NOCASE',
      );
      for (const layer of dto.layers) {
        const font = fontLookup.get(layer.font_family) as
          | { family: string; slug: string }
          | undefined;
        if (font) fonts.set(font.slug, { family: font.family, slug: font.slug });
      }
      content = {
        id: dto.id,
        name: dto.name,
        background_url: dto.background_url,
        layers: dto.layers,
        fonts: [...fonts.values()],
      };
    }
  }
  return {
    type: 'content_panel',
    revision: `${row.id}:${row.current_content_id ?? 'none'}:${contentRevision}:${row.updated_at}`,
    panel: { id: row.id, key: row.key, name: row.name },
    content,
  };
}

export function getFontCssForLayers(layers: ContentTextLayer[]): string[] {
  return [...new Set(layers.map((layer) => fontCssFamily(layer.font_family)))];
}

export function parseContentNameOrThrow(raw: unknown): string {
  return parseContentName(raw);
}
