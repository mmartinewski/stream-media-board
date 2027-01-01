import { existsSync, readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { X509Certificate } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { AppPaths } from '../config/paths.js';
import { getDb } from '../db/connection.js';
import { listContentPanels } from '../db/repositories/contentPanels.js';
import { HttpError } from '../middleware/errorHandler.js';

export function resolveLanCaPath(env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env.SMB_LAN_CA_FILE?.trim();
  if (fromEnv) return fromEnv;
  const programData = env.ProgramData || env.PROGRAMDATA || 'C:\\ProgramData';
  return join(programData, 'StreamMediaBoard', 'smb-caddy-root.crt');
}

export function listLanIpv4Addresses(): string[] {
  const result: string[] = [];
  const interfaces = networkInterfaces();
  for (const [name, entries] of Object.entries(interfaces)) {
    if (/vEthernet|Loopback|Virtual|WSL|Docker|Tailscale|ZeroTier/i.test(name)) continue;
    for (const entry of entries ?? []) {
      if (String(entry.family) !== 'IPv4') continue;
      if (entry.internal) continue;
      if (entry.address.startsWith('127.') || entry.address.startsWith('169.254.')) continue;
      if (!result.includes(entry.address)) result.push(entry.address);
    }
  }
  return result;
}

function readCaStatus(caPath: string): {
  exists: boolean;
  path: string;
  subject: string | null;
  thumbprint: string | null;
  not_after: string | null;
  download_url: string | null;
} {
  if (!existsSync(caPath)) {
    return {
      exists: false,
      path: caPath,
      subject: null,
      thumbprint: null,
      not_after: null,
      download_url: null,
    };
  }
  try {
    const cert = new X509Certificate(readFileSync(caPath));
    const subject = cert.subject.replace(/\r?\n/g, ', ').trim();
    const notAfter = new Date(cert.validTo);
    return {
      exists: true,
      path: caPath,
      subject,
      thumbprint: cert.fingerprint256.replace(/:/g, '').toUpperCase(),
      not_after: Number.isNaN(notAfter.getTime()) ? null : notAfter.toISOString(),
      download_url: '/api/lan/ca.crt',
    };
  } catch {
    return {
      exists: true,
      path: caPath,
      subject: null,
      thumbprint: null,
      not_after: null,
      download_url: '/api/lan/ca.crt',
    };
  }
}

export function lanHelpRouter(paths: AppPaths): Router {
  const router = Router();
  const caPath = resolveLanCaPath();

  router.get('/status', (_req: Request, res: Response, next: NextFunction) => {
    try {
      let panels: Array<{ key: string; name: string }> = [];
      try {
        const db = getDb(paths.databaseFile);
        panels = listContentPanels(db).map((panel) => ({
          key: panel.key,
          name: panel.name,
        }));
      } catch {
        /* content panels are optional for the help page */
      }
      res.json({
        lan_ips: listLanIpv4Addresses(),
        allowed_hosts: (process.env.SMB_ALLOWED_HOSTS ?? '')
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
        ca: readCaStatus(caPath),
        content_panels: panels,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/ca.crt', (_req: Request, res: Response, next: NextFunction) => {
    try {
      if (!existsSync(caPath)) {
        throw new HttpError(
          404,
          'LAN CA certificate not found. Run the LAN setup script on the server.',
          'lan_ca_missing',
        );
      }
      res.setHeader('Content-Type', 'application/x-x509-ca-cert');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="smb-caddy-root.crt"',
      );
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(caPath);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
