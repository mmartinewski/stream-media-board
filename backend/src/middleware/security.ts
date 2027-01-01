import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppPaths } from '../config/paths.js';
import { isHostAllowed, isOriginAllowed, type SecurityConfig } from '../config/security.js';
import { getDb } from '../db/connection.js';
import {
  getSessionTokenFromRequest,
  resolveSessionFromToken,
  setSessionCookie,
  tokensEqual,
} from '../services/auth.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface SecurityMiddleware {
  hostGuard: RequestHandler;
  originGuard: RequestHandler;
  sessionLoader: RequestHandler;
  apiGate: RequestHandler;
  validateCsrf: (req: Request) => boolean;
}

export function createSecurityMiddleware(
  paths: AppPaths,
  config: SecurityConfig,
): SecurityMiddleware {
  const validateCsrf = (req: Request): boolean => {
    if (!req.auth) return false;
    const header = req.headers['x-csrf-token'];
    const token = Array.isArray(header) ? header[0] : header;
    if (!token) return false;
    return tokensEqual(token, req.auth.csrfToken);
  };

  const hostGuard: RequestHandler = (req, res, next) => {
    if (!isHostAllowed(req.headers.host, config)) {
      res.status(403).json({
        error: 'invalid_host',
        message: 'Host is not allowed.',
      });
      return;
    }
    next();
  };

  const originGuard: RequestHandler = (req, res, next) => {
    if (MUTATING_METHODS.has(req.method.toUpperCase())) {
      if (!isOriginAllowed(req.headers.origin, config)) {
        res.status(403).json({
          error: 'invalid_origin',
          message: 'Origin is not allowed.',
        });
        return;
      }
    }
    next();
  };

  const sessionLoader: RequestHandler = (req, _res, next) => {
    try {
      const token = getSessionTokenFromRequest(req);
      if (!token) {
        next();
        return;
      }
      const db = getDb(paths.databaseFile);
      const context = resolveSessionFromToken(db, token);
      if (!context) {
        next();
        return;
      }
      req.auth = context;
      if (context.renewed) {
        setSessionCookie(req, _res, token);
      }
      next();
    } catch (err) {
      next(err);
    }
  };

  const apiGate: RequestHandler = (req, res, next) => {
    if (isPublicApiRequest(req.method, req.path)) {
      next();
      return;
    }
    if (!req.auth) {
      res.status(401).json({
        error: 'authentication_required',
        message: 'Authentication required.',
      });
      return;
    }
    if (MUTATING_METHODS.has(req.method.toUpperCase()) && !validateCsrf(req)) {
      res.status(403).json({
        error: 'invalid_csrf',
        message: 'Invalid CSRF token.',
      });
      return;
    }
    next();
  };

  return { hostGuard, originGuard, sessionLoader, apiGate, validateCsrf };
}

/**
 * Public API surface needed by OBS/browser sources, media playback, local
 * health checks, login/setup, the legacy Twitch OAuth callback, and external
 * webhooks. Everything else under /api is admin-only (default deny).
 *
 * `path` is relative to the `/api` mount point.
 */
export function isPublicApiRequest(methodRaw: string, pathRaw: string): boolean {
  const method = methodRaw.toUpperCase();
  const path = normalizePath(pathRaw);

  if (method === 'GET') {
    if (path === '/health') return true;
    if (path === '/auth/session') return true;
    if (path === '/integrations/twitch/callback') return true;
    if (path === '/browser-source/events') return true;
    if (/^\/browser-source\/media\/[^/]+$/.test(path)) return true;
    if (/^\/stage-categories\/by-key\/[^/]+$/.test(path)) return true;
    if (path === '/alerts/events') return true;
    if (/^\/content-panels\/by-key\/[^/]+$/.test(path)) return true;
    if (/^\/content-panels\/[^/]+\/events$/.test(path)) return true;
    if (/^\/content-items\/\d+\/background$/.test(path)) return true;
    if (/^\/content-fonts\/[^/]+\/(font\.css|[^/]+)$/.test(path)) return true;
    if (path.startsWith('/thumbnails/')) return true;
    if (path.startsWith('/category-thumbnails/')) return true;
    if (/^\/clips\/\d+\/(audio|video)$/.test(path)) return true;
    if (/^\/media-search\/cache\/[^/]+\/[^/]+\/(media|preview)$/.test(path)) return true;
    if (/^\/todo-lists\/thumbnails\/[^/]+$/.test(path)) return true;
    if (/^\/todo-lists\/\d+\/background$/.test(path)) return true;
    if (path === '/cue' || path === '/cue/sound') return true;
    return false;
  }

  if (method === 'POST') {
    if (path === '/auth/setup' || path === '/auth/login' || path === '/auth/logout') {
      return true;
    }
    if (path === '/webhooks/twitch/events') return true;
    if (path === '/webhooks/streamerbot/events') return true;
    if (
      /^\/browser-source\/playback\/[a-f0-9]{64}\/(started|completed|failed)$/.test(path)
    ) {
      return true;
    }
  }

  return false;
}

function normalizePath(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.length > 1 && trimmed.endsWith('/')) return trimmed.slice(0, -1);
  return trimmed || '/';
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({
      error: 'authentication_required',
      message: 'Authentication required.',
    });
    return;
  }
  next();
}
