import type { Database as BetterDatabase } from 'better-sqlite3';
import type { AppPaths } from '../config/paths.js';
import { migrateStoredMediaPaths } from '../services/storedMediaPaths.js';
import {
  ensureLayoutAreasSchema,
  migrateLegacyLayoutSettings,
  seedLayoutAreasIfEmpty,
} from './repositories/layoutAreas.js';
import {
  ensureStageCategoriesSchema,
  getDefaultStageCategory,
} from './repositories/stageCategories.js';
import { ensureTodoListsSchema } from './repositories/todoLists.js';
import { ensureMediaSearchCacheSchema } from './repositories/mediaSearchCache.js';
import { ensureTwitchStreamPresetsSchema } from './repositories/twitchPresets.js';
import { ensureAlertMediaTriggersSchema } from './repositories/alertMediaTriggers.js';
import { ensureStreamerBotWebhookEventsSchema } from './repositories/streamerBotWebhookEvents.js';
import { ensureMacrosSchema } from './repositories/macros.js';
import { ensureControlDashboardSchema } from './repositories/controlDashboard.js';
import { ensureContentPanelsSchema } from './repositories/contentPanels.js';
import { ensureContentFontsSchema } from '../services/contentFonts.js';
import { ensureAuthSchema } from './repositories/auth.js';
import { ensureChatCommandsSchema } from './repositories/chatCommands.js';
import { ensureChatCommandIconsSchema } from './repositories/chatCommandIcons.js';
import { ensureTwitchRewardsSchema } from './repositories/twitchRewards.js';
import { ensurePaidPlaybackQueueSchema } from './repositories/paidPlaybackQueue.js';
import { ensureChatActivitySchema } from './repositories/chatActivity.js';
import { initSecretStore } from '../services/secretStore.js';
import { migratePlaintextSecrets } from '../services/secretSettings.js';

// IMPORTANT: keep this in sync with `schema.sql` in the same folder.
// The `.sql` file is the human reference; this DDL is what actually runs.
const SCHEMA_DDL = `
CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS clip_categories (
    clip_id INTEGER NOT NULL,
    category_id INTEGER NOT NULL,
    PRIMARY KEY (clip_id, category_id),
    FOREIGN KEY (clip_id) REFERENCES clips(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS clips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    youtube_url TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    category_id INTEGER,
    tags TEXT,
    thumbnail_original_path TEXT NOT NULL,
    thumbnail_cropped_path TEXT NOT NULL,
    thumbnail_crop_meta TEXT,
    audio_path TEXT NOT NULL,
    clip_type TEXT NOT NULL DEFAULT 'audio',
    video_path TEXT,
    video_width INTEGER,
    video_height INTEGER,
    video_orientation TEXT,
    volume INTEGER NOT NULL DEFAULT 75,
    audio_normalize INTEGER NOT NULL DEFAULT 0,
    audio_fade INTEGER NOT NULL DEFAULT 0,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

INSERT OR IGNORE INTO app_settings(key, value) VALUES ('playback_volume', '75');
`;

export function migrate(db: BetterDatabase, paths: AppPaths): number {
  initSecretStore(paths);
  db.exec(SCHEMA_DDL);
  ensureAuthSchema(db);
  migratePlaintextSecrets(db, paths);
  ensureColumn(db, 'clips', 'volume', 'INTEGER NOT NULL DEFAULT 75');
  ensureColumn(db, 'clips', 'audio_normalize', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'clips', 'audio_fade', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'clips', 'clip_type', "TEXT NOT NULL DEFAULT 'audio'");
  ensureColumn(db, 'clips', 'video_path', 'TEXT');
  ensureColumn(db, 'clips', 'video_width', 'INTEGER');
  ensureColumn(db, 'clips', 'video_height', 'INTEGER');
  ensureColumn(db, 'clips', 'video_orientation', 'TEXT');
  ensureColumn(db, 'clips', 'default_layout_area_id', 'INTEGER');
  // Nullable on purpose: existing clips (and clips saved by older versions)
  // keep NULL and are displayed without any display-area crop.
  ensureColumn(db, 'clips', 'video_crop_meta', 'TEXT');
  ensureColumn(db, 'clips', 'mirror', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'clips', 'loop', 'INTEGER NOT NULL DEFAULT 0');
  db.prepare(
    `UPDATE clips SET video_orientation = 'landscape' WHERE video_orientation = 'square'`,
  ).run();
  ensureStageCategoriesSchema(db);
  ensureColumn(db, 'clips', 'stage_category_id', 'INTEGER');
  ensureLayoutAreasSchema(db);
  seedLayoutAreasIfEmpty(db);
  migrateLegacyLayoutSettings(db);
  const defaultStageCategory = getDefaultStageCategory(db);
  db.prepare(
    'UPDATE clips SET stage_category_id = ? WHERE stage_category_id IS NULL',
  ).run(defaultStageCategory.id);
  ensureTodoListsSchema(db);
  ensureMediaSearchCacheSchema(db);
  ensureChatCommandsSchema(db);
  ensureChatCommandIconsSchema(db);
  ensureTwitchRewardsSchema(db);
  ensurePaidPlaybackQueueSchema(db);
  ensureChatActivitySchema(db);
  ensureTwitchStreamPresetsSchema(db);
  ensureContentFontsSchema(db);
  ensureContentPanelsSchema(db);
  ensureAlertMediaTriggersSchema(db);
  ensureStreamerBotWebhookEventsSchema(db);
  ensureMacrosSchema(db);
  ensureControlDashboardSchema(db);
  migrateClipCategories(db);
  ensureColumn(db, 'categories', 'thumbnail_original_path', 'TEXT');
  ensureColumn(db, 'categories', 'thumbnail_cropped_path', 'TEXT');
  ensureColumn(db, 'categories', 'thumbnail_crop_meta', 'TEXT');
  return migrateStoredMediaPaths(db, paths);
}

function migrateClipCategories(db: BetterDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS clip_categories (
      clip_id INTEGER NOT NULL,
      category_id INTEGER NOT NULL,
      PRIMARY KEY (clip_id, category_id),
      FOREIGN KEY (clip_id) REFERENCES clips(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
    );
  `);
  db.prepare(
    `INSERT OR IGNORE INTO clip_categories (clip_id, category_id)
     SELECT id, category_id FROM clips WHERE category_id IS NOT NULL`,
  ).run();
}

function ensureColumn(
  db: BetterDatabase,
  table: string,
  column: string,
  definition: string,
): void {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
  }>;
  if (rows.some((row) => row.name === column)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
