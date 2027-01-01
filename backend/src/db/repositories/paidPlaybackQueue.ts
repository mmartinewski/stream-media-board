import type { Database as BetterDatabase } from 'better-sqlite3';
import type { RewardCurrency } from './twitchRewards.js';

export type PaidQueueStatus = 'queued' | 'playing' | 'completed' | 'failed' | 'canceled';

export interface PaidQueueRow {
  id: number;
  lane_key: string;
  stage_category_id: number | null;
  redemption_local_id: number | null;
  redemption_id: string | null;
  command_id: number | null;
  media_source: 'clip' | 'gif';
  clip_id: number | null;
  gif_provider: string | null;
  gif_external_id: string | null;
  media_title: string | null;
  viewer_id: string | null;
  viewer_login: string | null;
  viewer_name: string | null;
  cost: number;
  currency: RewardCurrency;
  status: PaidQueueStatus;
  playback_token: string | null;
  redeemed_at: string;
  enqueued_at: string;
  started_at: string | null;
  completed_at: string | null;
  canceled_at: string | null;
  max_display_duration_sec: number | null;
  expected_duration_ms: number | null;
  watchdog_at: number | null;
  error: string | null;
  credit_released: number;
  created_at: string;
  updated_at: string;
}

export interface PaidQueueDto {
  id: number;
  lane_key: string;
  stage_category_id: number | null;
  redemption_local_id: number | null;
  redemption_id: string | null;
  command_id: number | null;
  media_source: 'clip' | 'gif';
  clip_id: number | null;
  gif_provider: string | null;
  gif_external_id: string | null;
  media_title: string | null;
  viewer_id: string | null;
  viewer_login: string | null;
  viewer_name: string | null;
  cost: number;
  currency: RewardCurrency;
  status: PaidQueueStatus;
  redeemed_at: string;
  enqueued_at: string;
  started_at: string | null;
  completed_at: string | null;
  canceled_at: string | null;
  max_display_duration_sec: number | null;
  error: string | null;
  position: number | null;
}

export function ensurePaidPlaybackQueueSchema(db: BetterDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS paid_playback_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lane_key TEXT NOT NULL,
      stage_category_id INTEGER,
      redemption_local_id INTEGER,
      redemption_id TEXT,
      command_id INTEGER,
      media_source TEXT NOT NULL CHECK (media_source IN ('clip', 'gif')),
      clip_id INTEGER,
      gif_provider TEXT,
      gif_external_id TEXT,
      media_title TEXT,
      viewer_id TEXT,
      viewer_login TEXT,
      viewer_name TEXT,
      cost INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'channel_points'
        CHECK (currency IN ('channel_points', 'bits')),
      status TEXT NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'playing', 'completed', 'failed', 'canceled')),
      playback_token TEXT UNIQUE,
      redeemed_at TEXT NOT NULL,
      enqueued_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      started_at TEXT,
      completed_at TEXT,
      canceled_at TEXT,
      max_display_duration_sec INTEGER,
      expected_duration_ms INTEGER,
      watchdog_at INTEGER,
      error TEXT,
      credit_released INTEGER NOT NULL DEFAULT 0 CHECK (credit_released IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (redemption_local_id)
        REFERENCES chat_reward_redemptions(id) ON DELETE SET NULL,
      FOREIGN KEY (command_id) REFERENCES chat_commands(id) ON DELETE SET NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_paid_queue_redemption
      ON paid_playback_queue(redemption_local_id)
      WHERE redemption_local_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_paid_queue_lane_status
      ON paid_playback_queue(lane_key, status, redeemed_at, id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_paid_queue_bits_redemption
      ON paid_playback_queue(redemption_id)
      WHERE currency = 'bits' AND redemption_id IS NOT NULL;
  `);

  // Older versions allowed one playing item per stage lane. The paid queue is
  // now globally serialized: reconcile any leftover concurrent rows before
  // enforcing a single playing item across all lanes.
  const legacyPlaying = db
    .prepare(
      `SELECT id, lane_key FROM paid_playback_queue
       WHERE status = 'playing'
       ORDER BY COALESCE(started_at, created_at) ASC, id ASC`,
    )
    .all() as Array<{ id: number; lane_key: string }>;
  if (legacyPlaying.length > 1) {
    const failExtra = db.prepare(
      `UPDATE paid_playback_queue SET
         status = 'failed', error = ?, watchdog_at = NULL,
         updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    );
    for (const row of legacyPlaying.slice(1)) {
      failExtra.run(
        `Concurrent paid playback on lane ${row.lane_key} reconciled at startup.`,
        row.id,
      );
    }
  }
  db.exec(`
    DROP INDEX IF EXISTS idx_paid_queue_playing_lane;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_paid_queue_playing_single
      ON paid_playback_queue(status)
      WHERE status = 'playing';
  `);
}

function toDto(row: PaidQueueRow, position: number | null): PaidQueueDto {
  return {
    id: row.id,
    lane_key: row.lane_key,
    stage_category_id: row.stage_category_id,
    redemption_local_id: row.redemption_local_id,
    redemption_id: row.redemption_id,
    command_id: row.command_id,
    media_source: row.media_source,
    clip_id: row.clip_id,
    gif_provider: row.gif_provider,
    gif_external_id: row.gif_external_id,
    media_title: row.media_title,
    viewer_id: row.viewer_id,
    viewer_login: row.viewer_login,
    viewer_name: row.viewer_name,
    cost: row.cost,
    currency: row.currency,
    status: row.status,
    redeemed_at: row.redeemed_at,
    enqueued_at: row.enqueued_at,
    started_at: row.started_at,
    completed_at: row.completed_at,
    canceled_at: row.canceled_at,
    max_display_duration_sec: row.max_display_duration_sec,
    error: row.error,
    position,
  };
}

export function getPaidQueueRowById(
  db: BetterDatabase,
  id: number,
): PaidQueueRow | undefined {
  return db.prepare('SELECT * FROM paid_playback_queue WHERE id = ?').get(id) as
    | PaidQueueRow
    | undefined;
}

export function getPaidQueueRowByToken(
  db: BetterDatabase,
  token: string,
): PaidQueueRow | undefined {
  return db
    .prepare('SELECT * FROM paid_playback_queue WHERE playback_token = ?')
    .get(token) as PaidQueueRow | undefined;
}

export function getPaidQueueRowByBitsRedemptionId(
  db: BetterDatabase,
  redemptionId: string,
): PaidQueueRow | undefined {
  return db
    .prepare(
      "SELECT * FROM paid_playback_queue WHERE currency = 'bits' AND redemption_id = ?",
    )
    .get(redemptionId) as PaidQueueRow | undefined;
}

export function getPaidQueueRowByRedemptionLocalId(
  db: BetterDatabase,
  redemptionLocalId: number,
): PaidQueueRow | undefined {
  return db
    .prepare('SELECT * FROM paid_playback_queue WHERE redemption_local_id = ?')
    .get(redemptionLocalId) as PaidQueueRow | undefined;
}

export function getPlayingPaidQueueRow(
  db: BetterDatabase,
): PaidQueueRow | undefined {
  return db
    .prepare(
      "SELECT * FROM paid_playback_queue WHERE status = 'playing' ORDER BY id ASC LIMIT 1",
    )
    .get() as PaidQueueRow | undefined;
}

export function getPlayingPaidQueueRowForLane(
  db: BetterDatabase,
  laneKey: string,
): PaidQueueRow | undefined {
  return db
    .prepare(
      "SELECT * FROM paid_playback_queue WHERE lane_key = ? AND status = 'playing'",
    )
    .get(laneKey) as PaidQueueRow | undefined;
}

export function listQueuedPaidQueueRows(db: BetterDatabase): PaidQueueRow[] {
  return db
    .prepare(
      `SELECT * FROM paid_playback_queue
       WHERE status = 'queued'
       ORDER BY redeemed_at ASC, id ASC`,
    )
    .all() as PaidQueueRow[];
}

export function listQueuedPaidQueueRowsForLane(
  db: BetterDatabase,
  laneKey: string,
): PaidQueueRow[] {
  return db
    .prepare(
      `SELECT * FROM paid_playback_queue
       WHERE lane_key = ? AND status = 'queued'
       ORDER BY redeemed_at ASC, id ASC`,
    )
    .all(laneKey) as PaidQueueRow[];
}

export function listActivePaidQueueRows(db: BetterDatabase): PaidQueueRow[] {
  return db
    .prepare(
      `SELECT * FROM paid_playback_queue
       WHERE status IN ('queued', 'playing')
       ORDER BY CASE WHEN status = 'playing' THEN 0 ELSE 1 END,
                redeemed_at ASC, id ASC`,
    )
    .all() as PaidQueueRow[];
}

export function listActivePaidQueueDtos(db: BetterDatabase): PaidQueueDto[] {
  const rows = listActivePaidQueueRows(db);
  let nextPosition = 1;
  return rows.map((row) => {
    if (row.status === 'playing') {
      return toDto(row, 0);
    }
    return toDto(row, nextPosition++);
  });
}

export function listPlayingPaidQueueRows(db: BetterDatabase): PaidQueueRow[] {
  return db
    .prepare("SELECT * FROM paid_playback_queue WHERE status = 'playing'")
    .all() as PaidQueueRow[];
}

export function insertPaidQueueItem(
  db: BetterDatabase,
  input: {
    lane_key: string;
    stage_category_id?: number | null;
    redemption_local_id?: number | null;
    redemption_id?: string | null;
    command_id?: number | null;
    media_source: 'clip' | 'gif';
    clip_id?: number | null;
    gif_provider?: string | null;
    gif_external_id?: string | null;
    media_title?: string | null;
    viewer_id?: string | null;
    viewer_login?: string | null;
    viewer_name?: string | null;
    cost?: number;
    currency?: RewardCurrency;
    redeemed_at: string;
    status?: PaidQueueStatus;
    error?: string | null;
  },
): PaidQueueRow {
  const result = db
    .prepare(
      `INSERT INTO paid_playback_queue (
         lane_key, stage_category_id, redemption_local_id, redemption_id,
         command_id, media_source, clip_id, gif_provider, gif_external_id,
         media_title, viewer_id, viewer_login, viewer_name, cost, currency,
         status, redeemed_at, error
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.lane_key,
      input.stage_category_id ?? null,
      input.redemption_local_id ?? null,
      input.redemption_id ?? null,
      input.command_id ?? null,
      input.media_source,
      input.clip_id ?? null,
      input.gif_provider ?? null,
      input.gif_external_id ?? null,
      input.media_title ?? null,
      input.viewer_id ?? null,
      input.viewer_login ?? null,
      input.viewer_name ?? null,
      input.cost ?? 0,
      input.currency ?? 'channel_points',
      input.status ?? 'queued',
      input.redeemed_at,
      input.error ?? null,
    );
  return getPaidQueueRowById(db, Number(result.lastInsertRowid))!;
}

export function markPaidQueuePlaying(
  db: BetterDatabase,
  id: number,
  input: {
    playbackToken: string;
    startedAt: string;
    maxDisplayDurationSec: number | null;
    expectedDurationMs: number | null;
    watchdogAt: number;
  },
): PaidQueueRow {
  db.prepare(
    `UPDATE paid_playback_queue SET
       status = 'playing', playback_token = ?, started_at = ?, completed_at = NULL,
       canceled_at = NULL, error = NULL, max_display_duration_sec = ?,
       expected_duration_ms = ?, watchdog_at = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
  ).run(
    input.playbackToken,
    input.startedAt,
    input.maxDisplayDurationSec,
    input.expectedDurationMs,
    input.watchdogAt,
    id,
  );
  return getPaidQueueRowById(db, id)!;
}

export function markPaidQueueCompleted(db: BetterDatabase, id: number): PaidQueueRow {
  db.prepare(
    `UPDATE paid_playback_queue SET
       status = 'completed', completed_at = CURRENT_TIMESTAMP, error = NULL,
       watchdog_at = NULL, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
  ).run(id);
  return getPaidQueueRowById(db, id)!;
}

export function markPaidQueueFailed(
  db: BetterDatabase,
  id: number,
  error: string,
): PaidQueueRow {
  db.prepare(
    `UPDATE paid_playback_queue SET
       status = 'failed', error = ?, watchdog_at = NULL,
       updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
  ).run(error, id);
  return getPaidQueueRowById(db, id)!;
}

export function markPaidQueueCanceled(
  db: BetterDatabase,
  id: number,
  reason: string,
): PaidQueueRow {
  db.prepare(
    `UPDATE paid_playback_queue SET
       status = 'canceled', canceled_at = CURRENT_TIMESTAMP, error = ?,
       watchdog_at = NULL, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
  ).run(reason, id);
  return getPaidQueueRowById(db, id)!;
}

export function markPaidQueueCreditReleased(db: BetterDatabase, id: number): void {
  db.prepare(
    `UPDATE paid_playback_queue SET credit_released = 1, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
  ).run(id);
}

export function cancelPaidQueueItemByRedemptionLocalId(
  db: BetterDatabase,
  redemptionLocalId: number,
  reason: string,
): PaidQueueRow | null {
  const row = getPaidQueueRowByRedemptionLocalId(db, redemptionLocalId);
  if (!row || (row.status !== 'queued' && row.status !== 'playing')) return null;
  return markPaidQueueCanceled(db, row.id, reason);
}

export function countActivePaidQueueItems(db: BetterDatabase): number {
  const row = db
    .prepare(
      "SELECT COUNT(*) AS count FROM paid_playback_queue WHERE status IN ('queued', 'playing')",
    )
    .get() as { count: number };
  return row.count;
}

export function listPaidQueueRowsNeedingRedemptionRetry(
  db: BetterDatabase,
): PaidQueueRow[] {
  return db
    .prepare(
      `SELECT q.* FROM paid_playback_queue q
       JOIN chat_reward_redemptions r ON r.id = q.redemption_local_id
       WHERE r.twitch_status = 'UNFULFILLED'
         AND q.credit_released = 0
         AND q.status IN ('completed', 'failed', 'canceled')
       ORDER BY q.id ASC`,
    )
    .all() as PaidQueueRow[];
}
