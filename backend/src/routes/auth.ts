import { Router, type NextFunction, type Request, type Response } from 'express';
import type { AppPaths } from '../config/paths.js';
import { getDb } from '../db/connection.js';
import {
  createAuthPassword,
  deleteAllSessions,
  deleteSessionById,
  getAuthRecord,
  insertAuditLog,
  isAuthConfigured,
  updateAuthPassword,
} from '../db/repositories/auth.js';
import { logger } from '../lib/logger.js';
import { HttpError } from '../middleware/errorHandler.js';
import { LoginRateLimiter } from '../services/loginRateLimit.js';
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  clearSessionCookie,
  createSession,
  hashPassword,
  isValidPasswordStrength,
  setSessionCookie,
  tokensEqual,
  verifyPassword,
} from '../services/auth.js';

export function authRouter(paths: AppPaths): Router {
  const router = Router();
  const limiter = new LoginRateLimiter();

  const db = () => getDb(paths.databaseFile);
  const clientIp = (req: Request): string => req.ip || req.socket.remoteAddress || 'unknown';

  const checkRateLimit = (req: Request, res: Response): boolean => {
    const retryAfter = limiter.check(clientIp(req));
    if (retryAfter <= 0) return true;
    res.setHeader('Retry-After', String(retryAfter));
    res.status(429).json({
      error: 'too_many_attempts',
      message: 'Too many attempts. Try again later.',
    });
    return false;
  };

  router.get('/session', (req: Request, res: Response) => {
    const configured = isAuthConfigured(db());
    res.json({
      configured,
      authenticated: Boolean(req.auth),
      ...(req.auth ? { csrfToken: req.auth.csrfToken } : {}),
    });
  });

  router.post('/setup', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!checkRateLimit(req, res)) return;
      const database = db();
      if (isAuthConfigured(database)) {
        res.status(409).json({
          error: 'auth_already_configured',
          message: 'Authentication is already configured.',
        });
        return;
      }
      const password = (req.body as { password?: unknown } | undefined)?.password;
      if (!isValidPasswordStrength(password)) {
        limiter.recordFailure(clientIp(req));
        throw new HttpError(
          400,
          `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
          'invalid_password',
        );
      }
      const { hash, salt } = await hashPassword(password);
      if (!createAuthPassword(database, hash, salt)) {
        res.status(409).json({
          error: 'auth_already_configured',
          message: 'Authentication is already configured.',
        });
        return;
      }
      const session = createSession(database);
      setSessionCookie(req, res, session.token);
      insertAuditLog(database, { event: 'setup_completed', ip: clientIp(req) });
      limiter.reset(clientIp(req));
      logger.info('admin password configured');
      res.status(201).json({
        configured: true,
        authenticated: true,
        csrfToken: session.csrfToken,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!checkRateLimit(req, res)) return;
      const database = db();
      const auth = getAuthRecord(database);
      if (!auth) {
        res.status(409).json({
          error: 'auth_not_configured',
          message: 'Authentication is not configured yet.',
        });
        return;
      }
      const password = (req.body as { password?: unknown } | undefined)?.password;
      if (typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) {
        limiter.recordFailure(clientIp(req));
        res.status(401).json({
          error: 'invalid_credentials',
          message: 'Invalid password.',
        });
        return;
      }
      const valid = await verifyPassword(password, auth.password_salt, auth.password_hash);
      if (!valid) {
        limiter.recordFailure(clientIp(req));
        insertAuditLog(database, { event: 'login_failed', ip: clientIp(req) });
        logger.warn('admin login failed', { ip: clientIp(req) });
        res.status(401).json({
          error: 'invalid_credentials',
          message: 'Invalid password.',
        });
        return;
      }
      const session = createSession(database);
      setSessionCookie(req, res, session.token);
      limiter.reset(clientIp(req));
      insertAuditLog(database, { event: 'login_success', ip: clientIp(req) });
      res.json({
        configured: true,
        authenticated: true,
        csrfToken: session.csrfToken,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', (req: Request, res: Response, _next: NextFunction) => {
    const database = db();
    if (req.auth) {
      const header = req.headers['x-csrf-token'];
      const token = Array.isArray(header) ? header[0] : header;
      if (!token || !tokensEqual(token, req.auth.csrfToken)) {
        res.status(403).json({
          error: 'invalid_csrf',
          message: 'Invalid CSRF token.',
        });
        return;
      }
      deleteSessionById(database, req.auth.sessionId);
      insertAuditLog(database, { event: 'logout', ip: clientIp(req) });
    }
    clearSessionCookie(req, res);
    res.json({ authenticated: false });
  });

  router.post('/password', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.auth) {
        throw new HttpError(401, 'Authentication required.', 'authentication_required');
      }
      const header = req.headers['x-csrf-token'];
      const csrf = Array.isArray(header) ? header[0] : header;
      if (!csrf || !tokensEqual(csrf, req.auth.csrfToken)) {
        throw new HttpError(403, 'Invalid CSRF token.', 'invalid_csrf');
      }
      const database = db();
      const auth = getAuthRecord(database);
      if (!auth) {
        throw new HttpError(409, 'Authentication is not configured.', 'auth_not_configured');
      }
      const body = (req.body ?? {}) as {
        current_password?: unknown;
        new_password?: unknown;
      };
      const currentPassword = body.current_password;
      const newPassword = body.new_password;
      if (
        typeof currentPassword !== 'string' ||
        currentPassword.length > MAX_PASSWORD_LENGTH
      ) {
        throw new HttpError(401, 'Invalid password.', 'invalid_credentials');
      }
      const valid = await verifyPassword(
        currentPassword,
        auth.password_salt,
        auth.password_hash,
      );
      if (!valid) {
        insertAuditLog(database, { event: 'password_change_failed', ip: clientIp(req) });
        throw new HttpError(401, 'Invalid password.', 'invalid_credentials');
      }
      if (!isValidPasswordStrength(newPassword)) {
        throw new HttpError(
          400,
          `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
          'invalid_password',
        );
      }
      const { hash, salt } = await hashPassword(newPassword);
      updateAuthPassword(database, hash, salt);
      deleteAllSessions(database);
      const session = createSession(database);
      setSessionCookie(req, res, session.token);
      insertAuditLog(database, { event: 'password_changed', ip: clientIp(req) });
      res.json({
        configured: true,
        authenticated: true,
        csrfToken: session.csrfToken,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
