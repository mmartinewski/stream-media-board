export const DEFAULT_HOST = '127.0.0.1';

/**
 * Host the HTTP server binds to. Loopback by default; binding to a LAN
 * interface requires an explicit SMB_HOST override (not recommended; use the
 * HTTPS reverse proxy documented in docs/security.md).
 */
export function resolveHost(): string {
  const raw = process.env.SMB_HOST?.trim();
  if (!raw) return DEFAULT_HOST;
  return raw;
}
