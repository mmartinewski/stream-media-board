import type { Database as BetterDatabase } from 'better-sqlite3';
import { HttpError } from '../middleware/errorHandler.js';

const KEY_PAID_LOOP_DURATION = 'chat_commands.paid_loop_clip_duration_seconds';
export const PAID_LOOP_DURATION_DEFAULT = 10;
export const PAID_LOOP_DURATION_MIN = 1;
export const PAID_LOOP_DURATION_MAX = 300;

function appSetting(db: BetterDatabase, key: string): string | null {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export function getPaidLoopClipDurationSeconds(db: BetterDatabase): number {
  const raw = appSetting(db, KEY_PAID_LOOP_DURATION);
  if (raw === null) return PAID_LOOP_DURATION_DEFAULT;
  const value = Number(raw);
  if (
    !Number.isInteger(value) ||
    value < PAID_LOOP_DURATION_MIN ||
    value > PAID_LOOP_DURATION_MAX
  ) {
    return PAID_LOOP_DURATION_DEFAULT;
  }
  return value;
}

export function parsePaidLoopClipDurationSeconds(raw: unknown): number {
  const value =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && raw.trim()
        ? Number(raw)
        : NaN;
  if (
    !Number.isInteger(value) ||
    value < PAID_LOOP_DURATION_MIN ||
    value > PAID_LOOP_DURATION_MAX
  ) {
    throw new HttpError(
      400,
      'Paid loop clip duration must be an integer between 1 and 300 seconds.',
      'invalid_paid_loop_duration',
    );
  }
  return value;
}

export function setPaidLoopClipDurationSeconds(
  db: BetterDatabase,
  raw: unknown,
): number {
  const value = parsePaidLoopClipDurationSeconds(raw);
  db.prepare(
    `INSERT INTO app_settings(key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(KEY_PAID_LOOP_DURATION, String(value));
  return value;
}
