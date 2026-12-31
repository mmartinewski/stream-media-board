import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
  type ScryptOptions,
} from 'node:crypto';
import { promisify } from 'node:util';
import type { Request, Response } from 'express';
import type { Database as BetterDatabase } from 'better-sqlite3';
import {
  deleteExpiredSessions,
  getSessionByTokenHash,
  insertSession,
  touchSession,
} from '../db/repositories/auth.js';

export const SESSION_COOKIE_NAME = 'smb_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_RENEW_THRESHOLD_MS = 60 * 1000;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 1024;

const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_OPTIONS: ScryptOptions = {
  N: 16384,
  r: 8,
  p: 1,
  maxmem: 64 * 1024 * 1024,
};

export interface RequestAuthContext {
  sessionId: string;
  csrfToken: string;
  expiresAt: number;
  renewed: boolean;
}

const scryptAsync = promisify(scryptCallback) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options?: ScryptOptions,
) => Promise<Buffer>;

export async function hashPassword(
  password: string,
): Promise<{ hash: string; salt: string }> {
  const salt = randomBytes(16);
  const derived = await scryptAsync(password, salt, SCRYPT_KEY_LENGTH, SCRYPT_OPTIONS);
  return { hash: derived.toString('hex'), salt: salt.toString('hex') };
}

export async function verifyPassword(
  password: string,
  saltHex: string,
  expectedHashHex: string,
): Promise<boolean> {
  try {
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (salt.length === 0 || expected.length === 0) return false;
    const derived = await scryptAsync(password, salt, expected.length, SCRYPT_OPTIONS);
    if (derived.length !== expected.length) return false;
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function isValidPasswordStrength(password: unknown): password is string {
  return (
    typeof password === 'string' &&
    password.length >= MIN_PASSWORD_LENGTH &&
    password.length <= MAX_PASSWORD_LENGTH
  );
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function createSession(
  db: BetterDatabase,
  now = Date.now(),
): { token: string; csrfToken: string; expiresAt: number; sessionId: string } {
  deleteExpiredSessions(db, now);
  const token = randomBytes(32).toString('base64url');
  const csrfToken = randomBytes(32).toString('hex');
  const sessionId = randomUUID();
  const expiresAt = now + SESSION_TTL_MS;
  insertSession(db, {
    id: sessionId,
    token_hash: hashSessionToken(token),
    csrf_token: csrfToken,
    created_at: now,
    expires_at: expiresAt,
    last_seen_at: now,
  });
  return { token, csrfToken, expiresAt, sessionId };
}

export function resolveSessionFromToken(
  db: BetterDatabase,
  token: string,
  now = Date.now(),
): RequestAuthContext | null {
  if (!token) return null;
  const tokenHash = hashSessionToken(token);
  const row = getSessionByTokenHash(db, tokenHash);
  if (!row) return null;
  if (row.expires_at <= now) {
    deleteExpiredSessions(db, now);
    return null;
  }

  let renewed = false;
  let expiresAt = row.expires_at;
  if (now - row.last_seen_at > SESSION_RENEW_THRESHOLD_MS) {
    expiresAt = now + SESSION_TTL_MS;
    touchSession(db, row.id, now, expiresAt);
    renewed = true;
  }

  return {
    sessionId: row.id,
    csrfToken: row.csrf_token,
    expiresAt,
    renewed,
  };
}

export function getSessionTokenFromRequest(req: Request): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if (name !== SESSION_COOKIE_NAME) continue;
    const rawValue = part.slice(index + 1).trim();
    if (!rawValue) return null;
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

export function isSecureCookieRequest(req: Request): boolean {
  const override = process.env.SMB_COOKIE_SECURE?.trim();
  if (override === '1' || override === 'true') return true;
  if (override === '0' || override === 'false') return false;
  return req.secure;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'strict',
    path: '/',
    secure: isSecureCookieRequest(req),
    maxAge: SESSION_TTL_MS,
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'strict',
    path: '/',
    secure: isSecureCookieRequest(req),
  });
}

export function tokensEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
