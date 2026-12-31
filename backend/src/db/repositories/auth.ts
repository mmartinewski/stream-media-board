import type { Database as BetterDatabase } from 'better-sqlite3';

export interface AuthRecord {
  id: number;
  password_hash: string;
  password_salt: string;
  password_updated_at: string;
}

export interface SessionRecord {
  id: string;
  token_hash: string;
  csrf_token: string;
  created_at: number;
  expires_at: number;
  last_seen_at: number;
}

export function ensureAuthSchema(db: BetterDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_auth (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      password_updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      csrf_token TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_app_sessions_token_hash ON app_sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_app_sessions_expires_at ON app_sessions(expires_at);

    CREATE TABLE IF NOT EXISTS security_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL,
      event TEXT NOT NULL,
      ip TEXT,
      detail TEXT
    );
  `);
}

export function getAuthRecord(db: BetterDatabase): AuthRecord | null {
  const row = db.prepare('SELECT * FROM app_auth WHERE id = 1').get() as
    | AuthRecord
    | undefined;
  return row ?? null;
}

export function isAuthConfigured(db: BetterDatabase): boolean {
  return getAuthRecord(db) !== null;
}

export function createAuthPassword(
  db: BetterDatabase,
  passwordHash: string,
  passwordSalt: string,
): boolean {
  const result = db
    .prepare(
      `INSERT OR IGNORE INTO app_auth(id, password_hash, password_salt, password_updated_at)
       VALUES (1, ?, ?, ?)`,
    )
    .run(passwordHash, passwordSalt, new Date().toISOString());
  return result.changes > 0;
}

export function updateAuthPassword(
  db: BetterDatabase,
  passwordHash: string,
  passwordSalt: string,
): void {
  db.prepare(
    `INSERT INTO app_auth(id, password_hash, password_salt, password_updated_at)
     VALUES (1, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       password_hash = excluded.password_hash,
       password_salt = excluded.password_salt,
       password_updated_at = excluded.password_updated_at`,
  ).run(passwordHash, passwordSalt, new Date().toISOString());
}

export function insertSession(
  db: BetterDatabase,
  session: SessionRecord,
): void {
  db.prepare(
    `INSERT INTO app_sessions(id, token_hash, csrf_token, created_at, expires_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    session.id,
    session.token_hash,
    session.csrf_token,
    session.created_at,
    session.expires_at,
    session.last_seen_at,
  );
}

export function getSessionByTokenHash(
  db: BetterDatabase,
  tokenHash: string,
): SessionRecord | null {
  const row = db.prepare('SELECT * FROM app_sessions WHERE token_hash = ?').get(tokenHash) as
    | SessionRecord
    | undefined;
  return row ?? null;
}

export function touchSession(
  db: BetterDatabase,
  sessionId: string,
  lastSeenAt: number,
  expiresAt: number,
): void {
  db.prepare(
    'UPDATE app_sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?',
  ).run(lastSeenAt, expiresAt, sessionId);
}

export function deleteSessionById(db: BetterDatabase, sessionId: string): void {
  db.prepare('DELETE FROM app_sessions WHERE id = ?').run(sessionId);
}

export function deleteSessionByTokenHash(db: BetterDatabase, tokenHash: string): void {
  db.prepare('DELETE FROM app_sessions WHERE token_hash = ?').run(tokenHash);
}

export function deleteAllSessions(db: BetterDatabase): void {
  db.prepare('DELETE FROM app_sessions').run();
}

export function deleteExpiredSessions(db: BetterDatabase, now = Date.now()): void {
  db.prepare('DELETE FROM app_sessions WHERE expires_at <= ?').run(now);
}

export function insertAuditLog(
  db: BetterDatabase,
  entry: { event: string; ip?: string | null; detail?: string | null },
): void {
  try {
    db.prepare(
      `INSERT INTO security_audit_log(created_at, event, ip, detail)
       VALUES (?, ?, ?, ?)`,
    ).run(
      new Date().toISOString(),
      entry.event,
      entry.ip ?? null,
      entry.detail ?? null,
    );
  } catch {
    /* auditing must never break authentication flow */
  }
}
