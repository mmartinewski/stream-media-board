import type { Database as BetterDatabase } from 'better-sqlite3';

export type CommandIconSize = 28 | 56 | 112;
export const COMMAND_ICON_SIZES: readonly CommandIconSize[] = [28, 56, 112];

export interface ChatCommandIconRow {
  command_id: number;
  file_28: string;
  file_56: string;
  file_112: string;
  version: string;
  created_at: string;
  updated_at: string;
}

export interface ChatCommandIconsDto {
  command_id: number;
  version: string;
  urls: {
    28: string;
    56: string;
    112: string;
  };
  updated_at: string;
}

export function ensureChatCommandIconsSchema(db: BetterDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_command_icons (
      command_id INTEGER PRIMARY KEY,
      file_28 TEXT NOT NULL,
      file_56 TEXT NOT NULL,
      file_112 TEXT NOT NULL,
      version TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (command_id) REFERENCES chat_commands(id) ON DELETE CASCADE
    );
  `);
}

export function getChatCommandIconRow(
  db: BetterDatabase,
  commandId: number,
): ChatCommandIconRow | undefined {
  return db
    .prepare('SELECT * FROM chat_command_icons WHERE command_id = ?')
    .get(commandId) as ChatCommandIconRow | undefined;
}

export function listChatCommandIconRows(db: BetterDatabase): ChatCommandIconRow[] {
  return db.prepare('SELECT * FROM chat_command_icons').all() as ChatCommandIconRow[];
}

function iconUrl(commandId: number, size: CommandIconSize, version: string): string {
  return `/api/chat-commands/icons/${commandId}/${size}?v=${encodeURIComponent(version)}`;
}

export function getChatCommandIconsDto(
  db: BetterDatabase,
  commandId: number,
): ChatCommandIconsDto | null {
  const row = getChatCommandIconRow(db, commandId);
  if (!row) return null;
  return {
    command_id: row.command_id,
    version: row.version,
    urls: {
      28: iconUrl(row.command_id, 28, row.version),
      56: iconUrl(row.command_id, 56, row.version),
      112: iconUrl(row.command_id, 112, row.version),
    },
    updated_at: row.updated_at,
  };
}

export function upsertChatCommandIcons(
  db: BetterDatabase,
  input: {
    commandId: number;
    file28: string;
    file56: string;
    file112: string;
    version: string;
  },
): ChatCommandIconsDto {
  db.prepare(
    `INSERT INTO chat_command_icons (command_id, file_28, file_56, file_112, version)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(command_id) DO UPDATE SET
       file_28 = excluded.file_28,
       file_56 = excluded.file_56,
       file_112 = excluded.file_112,
       version = excluded.version,
       updated_at = CURRENT_TIMESTAMP`,
  ).run(
    input.commandId,
    input.file28,
    input.file56,
    input.file112,
    input.version,
  );
  return getChatCommandIconsDto(db, input.commandId)!;
}

export function deleteChatCommandIconsRow(
  db: BetterDatabase,
  commandId: number,
): boolean {
  return (
    db.prepare('DELETE FROM chat_command_icons WHERE command_id = ?').run(commandId)
      .changes > 0
  );
}
