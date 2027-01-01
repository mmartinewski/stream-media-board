import type { Database as BetterDatabase } from 'better-sqlite3';

export type ChatActivityCategory = 'command' | 'reward' | 'queue';

export interface ChatActivityDto {
  id: number;
  created_at: string;
  category: ChatActivityCategory;
  status: string;
  command_text: string | null;
  viewer_name: string | null;
  media_title: string | null;
  detail: string | null;
}

const MAX_ACTIVITY_ROWS = 500;

export function ensureChatActivitySchema(db: BetterDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_activity_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      category TEXT NOT NULL CHECK (category IN ('command', 'reward', 'queue')),
      status TEXT NOT NULL,
      command_text TEXT,
      viewer_name TEXT,
      media_title TEXT,
      detail TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_chat_activity_created
      ON chat_activity_log(id DESC);
  `);
}

export function logChatActivity(
  db: BetterDatabase,
  input: {
    category: ChatActivityCategory;
    status: string;
    commandText?: string | null;
    viewerName?: string | null;
    mediaTitle?: string | null;
    detail?: string | null;
  },
): void {
  try {
    db.transaction(() => {
      db.prepare(
        `INSERT INTO chat_activity_log (
           category, status, command_text, viewer_name, media_title, detail
         ) VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(
        input.category,
        input.status,
        input.commandText ?? null,
        input.viewerName ?? null,
        input.mediaTitle ?? null,
        input.detail ?? null,
      );
      db.prepare(
        `DELETE FROM chat_activity_log
         WHERE id NOT IN (
           SELECT id FROM chat_activity_log ORDER BY id DESC LIMIT ?
         )`,
      ).run(MAX_ACTIVITY_ROWS);
    })();
  } catch {
    /* Activity logging must never break playback or rewards. */
  }
}

export function listChatActivity(
  db: BetterDatabase,
  limit = 30,
): ChatActivityDto[] {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  return db
    .prepare(
      `SELECT * FROM chat_activity_log ORDER BY id DESC LIMIT ?`,
    )
    .all(safeLimit) as ChatActivityDto[];
}
