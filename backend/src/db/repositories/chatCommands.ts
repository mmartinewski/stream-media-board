import type { Database as BetterDatabase } from 'better-sqlite3';
import type { MediaSearchProviderId } from '../../services/mediaSearchTypes.js';
import {
  getBitsPowerUpDtoForCommand,
  getChannelPointsRewardDtoForCommand,
  type TwitchRewardConfigDto,
} from './twitchRewards.js';
import {
  getChatCommandIconsDto,
  type ChatCommandIconsDto,
} from './chatCommandIcons.js';

export interface ChatCommandRow {
  id: number;
  command: string;
  enabled: number;
  clip_id: number | null;
  gif_provider: string | null;
  gif_external_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChatCommandListRow extends ChatCommandRow {
  media_title: string | null;
  clip_type: string | null;
}

export type ChatCommandMediaRef =
  | { type: 'clip'; id: number }
  | { type: 'gif'; provider: MediaSearchProviderId; externalId: string };

export interface ChatCommandDto {
  id: number;
  command: string;
  enabled: boolean;
  media_type: 'clip' | 'gif';
  clip_id: number | null;
  gif_provider: string | null;
  gif_external_id: string | null;
  media_title: string;
  clip_type: 'audio' | 'video' | null;
  channel_points_reward: TwitchRewardConfigDto | null;
  bits_power_up: TwitchRewardConfigDto | null;
  icons: ChatCommandIconsDto | null;
  created_at: string;
  updated_at: string;
}

const CHAT_COMMAND_SELECT = `
  SELECT cc.*, COALESCE(c.title, m.title, '') AS media_title, c.clip_type AS clip_type
  FROM chat_commands cc
  LEFT JOIN clips c ON c.id = cc.clip_id
  LEFT JOIN media_search_cache m
    ON m.provider = cc.gif_provider AND m.external_id = cc.gif_external_id
`;

export function ensureChatCommandsSchema(db: BetterDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_commands (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      command TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
      clip_id INTEGER,
      gif_provider TEXT,
      gif_external_id TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CHECK (
        (clip_id IS NOT NULL AND gif_provider IS NULL AND gif_external_id IS NULL)
        OR
        (clip_id IS NULL AND gif_provider IS NOT NULL AND gif_external_id IS NOT NULL)
      ),
      FOREIGN KEY (clip_id) REFERENCES clips(id) ON DELETE CASCADE,
      FOREIGN KEY (gif_provider, gif_external_id)
        REFERENCES media_search_cache(provider, external_id) ON DELETE CASCADE
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_commands_command
      ON chat_commands(command COLLATE NOCASE);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_commands_clip
      ON chat_commands(clip_id) WHERE clip_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_commands_gif
      ON chat_commands(gif_provider, gif_external_id) WHERE gif_provider IS NOT NULL;
  `);
}

function rowToDto(row: ChatCommandListRow): ChatCommandDto {
  const mediaType = row.clip_id != null ? 'clip' : 'gif';
  return {
    id: row.id,
    command: row.command,
    enabled: row.enabled === 1,
    media_type: mediaType,
    clip_id: row.clip_id,
    gif_provider: row.gif_provider,
    gif_external_id: row.gif_external_id,
    media_title: row.media_title ?? '',
    clip_type:
      row.clip_type === 'video' ? 'video' : row.clip_type === 'audio' ? 'audio' : null,
    channel_points_reward: null,
    bits_power_up: null,
    icons: null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function withReward(db: BetterDatabase, dto: ChatCommandDto): ChatCommandDto {
  return {
    ...dto,
    channel_points_reward: getChannelPointsRewardDtoForCommand(db, dto.id),
    bits_power_up: getBitsPowerUpDtoForCommand(db, dto.id),
    icons: getChatCommandIconsDto(db, dto.id),
  };
}

export function listChatCommands(db: BetterDatabase, search?: string): ChatCommandDto[] {
  const filter = search?.trim();
  if (!filter) {
    const rows = db
      .prepare(`${CHAT_COMMAND_SELECT} ORDER BY cc.command COLLATE NOCASE ASC`)
      .all() as ChatCommandListRow[];
    return rows.map((row) => withReward(db, rowToDto(row)));
  }
  const like = `%${filter}%`;
  const rows = db
    .prepare(
      `${CHAT_COMMAND_SELECT}
       WHERE cc.command LIKE ? COLLATE NOCASE
          OR COALESCE(c.title, m.title, '') LIKE ? COLLATE NOCASE
       ORDER BY cc.command COLLATE NOCASE ASC`,
    )
    .all(like, like) as ChatCommandListRow[];
  return rows.map((row) => withReward(db, rowToDto(row)));
}

export function getChatCommandById(
  db: BetterDatabase,
  id: number,
): ChatCommandListRow | undefined {
  return db.prepare(`${CHAT_COMMAND_SELECT} WHERE cc.id = ?`).get(id) as
    | ChatCommandListRow
    | undefined;
}

export function getChatCommandDtoById(
  db: BetterDatabase,
  id: number,
): ChatCommandDto | undefined {
  const row = getChatCommandById(db, id);
  return row ? withReward(db, rowToDto(row)) : undefined;
}

export function getChatCommandRowByMedia(
  db: BetterDatabase,
  media: ChatCommandMediaRef,
): ChatCommandRow | undefined {
  if (media.type === 'clip') {
    return db.prepare('SELECT * FROM chat_commands WHERE clip_id = ?').get(media.id) as
      | ChatCommandRow
      | undefined;
  }
  return db
    .prepare(
      'SELECT * FROM chat_commands WHERE gif_provider = ? AND gif_external_id = ?',
    )
    .get(media.provider, media.externalId) as ChatCommandRow | undefined;
}

export function getChatCommandDtoByMedia(
  db: BetterDatabase,
  media: ChatCommandMediaRef,
): ChatCommandDto | undefined {
  const row =
    media.type === 'clip'
      ? (db
          .prepare(`${CHAT_COMMAND_SELECT} WHERE cc.clip_id = ?`)
          .get(media.id) as ChatCommandListRow | undefined)
      : (db
          .prepare(
            `${CHAT_COMMAND_SELECT} WHERE cc.gif_provider = ? AND cc.gif_external_id = ?`,
          )
          .get(media.provider, media.externalId) as ChatCommandListRow | undefined);
  return row ? withReward(db, rowToDto(row)) : undefined;
}

export function getChatCommandRowByCommand(
  db: BetterDatabase,
  command: string,
): ChatCommandRow | undefined {
  return db
    .prepare('SELECT * FROM chat_commands WHERE command = ? COLLATE NOCASE')
    .get(command) as ChatCommandRow | undefined;
}

export function getEnabledChatCommandRowByCommand(
  db: BetterDatabase,
  command: string,
): ChatCommandRow | undefined {
  return db
    .prepare(
      'SELECT * FROM chat_commands WHERE command = ? COLLATE NOCASE AND enabled = 1',
    )
    .get(command) as ChatCommandRow | undefined;
}

export function getChatCommandsByClipIds(
  db: BetterDatabase,
  clipIds: number[],
): Map<number, ChatCommandDto> {
  const map = new Map<number, ChatCommandDto>();
  if (clipIds.length === 0) return map;
  const placeholders = clipIds.map(() => '?').join(', ');
  const rows = db
    .prepare(`${CHAT_COMMAND_SELECT} WHERE cc.clip_id IN (${placeholders})`)
    .all(...clipIds) as ChatCommandListRow[];
  for (const row of rows) {
    const dto = withReward(db, rowToDto(row));
    if (dto.clip_id != null) map.set(dto.clip_id, dto);
  }
  return map;
}

export function listChatCommandClipIds(db: BetterDatabase): Set<number> {
  const rows = db
    .prepare('SELECT clip_id FROM chat_commands WHERE clip_id IS NOT NULL')
    .all() as Array<{ clip_id: number }>;
  return new Set(rows.map((row) => row.clip_id));
}

export function listChatCommandGifKeys(db: BetterDatabase): Set<string> {
  const rows = db
    .prepare(
      'SELECT gif_provider, gif_external_id FROM chat_commands WHERE gif_provider IS NOT NULL AND gif_external_id IS NOT NULL',
    )
    .all() as Array<{ gif_provider: string; gif_external_id: string }>;
  return new Set(rows.map((row) => `${row.gif_provider}:${row.gif_external_id}`));
}

const legacyMediaSourceCache = new WeakMap<BetterDatabase, boolean>();

function hasLegacyMediaSourceColumn(db: BetterDatabase): boolean {
  const cached = legacyMediaSourceCache.get(db);
  if (cached !== undefined) return cached;
  const columns = db.prepare('PRAGMA table_info(chat_commands)').all() as Array<{
    name: string;
  }>;
  const present = columns.some((column) => column.name === 'media_source');
  legacyMediaSourceCache.set(db, present);
  return present;
}

export function insertChatCommandRow(
  db: BetterDatabase,
  media: ChatCommandMediaRef,
  command: string,
  enabled: boolean,
): ChatCommandRow {
  const legacyMediaSource = hasLegacyMediaSourceColumn(db);
  const result =
    media.type === 'clip'
      ? legacyMediaSource
        ? db
            .prepare(
              'INSERT INTO chat_commands (command, enabled, clip_id, media_source) VALUES (?, ?, ?, ?)',
            )
            .run(command, enabled ? 1 : 0, media.id, 'clip')
        : db
            .prepare(
              'INSERT INTO chat_commands (command, enabled, clip_id) VALUES (?, ?, ?)',
            )
            .run(command, enabled ? 1 : 0, media.id)
      : legacyMediaSource
        ? db
            .prepare(
              'INSERT INTO chat_commands (command, enabled, gif_provider, gif_external_id, media_source) VALUES (?, ?, ?, ?, ?)',
            )
            .run(command, enabled ? 1 : 0, media.provider, media.externalId, 'gif')
        : db
            .prepare(
              'INSERT INTO chat_commands (command, enabled, gif_provider, gif_external_id) VALUES (?, ?, ?, ?)',
            )
            .run(command, enabled ? 1 : 0, media.provider, media.externalId);
  return db
    .prepare('SELECT * FROM chat_commands WHERE id = ?')
    .get(Number(result.lastInsertRowid)) as ChatCommandRow;
}

export function updateChatCommandRow(
  db: BetterDatabase,
  id: number,
  input: { command?: string; enabled?: boolean },
): ChatCommandRow {
  const current = db.prepare('SELECT * FROM chat_commands WHERE id = ?').get(id) as
    | ChatCommandRow
    | undefined;
  if (!current) {
    throw new Error('chat_command_not_found');
  }
  const command = input.command ?? current.command;
  const enabled = input.enabled === undefined ? current.enabled : input.enabled ? 1 : 0;
  db.prepare(
    `UPDATE chat_commands
     SET command = ?, enabled = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
  ).run(command, enabled, id);
  return db.prepare('SELECT * FROM chat_commands WHERE id = ?').get(id) as ChatCommandRow;
}

export function deleteChatCommandRow(db: BetterDatabase, id: number): boolean {
  const result = db.prepare('DELETE FROM chat_commands WHERE id = ?').run(id);
  return result.changes > 0;
}

export function deleteChatCommandRowByMedia(
  db: BetterDatabase,
  media: ChatCommandMediaRef,
): boolean {
  const result =
    media.type === 'clip'
      ? db.prepare('DELETE FROM chat_commands WHERE clip_id = ?').run(media.id)
      : db
          .prepare(
            'DELETE FROM chat_commands WHERE gif_provider = ? AND gif_external_id = ?',
          )
          .run(media.provider, media.externalId);
  return result.changes > 0;
}
