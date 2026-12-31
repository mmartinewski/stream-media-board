export interface HostRule {
  /** Hostname without port; IPv6 literals keep their brackets, e.g. "[::1]". */
  hostname: string;
  /** Explicit port, or null to accept any port for that hostname. */
  port: string | null;
}

export interface SecurityConfig {
  hostRules: HostRule[];
  allowedOrigins: Set<string>;
}

const DEFAULT_ALLOWED_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

export function loadSecurityConfig(env: NodeJS.ProcessEnv = process.env): SecurityConfig {
  const entries = [
    ...DEFAULT_ALLOWED_HOSTS,
    ...splitEnvList(env.SMB_ALLOWED_HOSTS),
  ];
  const hostRules: HostRule[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const rule = parseHostRule(entry);
    if (!rule) continue;
    const key = `${rule.hostname}:${rule.port ?? '*'}`;
    if (seen.has(key)) continue;
    seen.add(key);
    hostRules.push(rule);
  }

  const allowedOrigins = new Set<string>();
  for (const origin of splitEnvList(env.SMB_ALLOWED_ORIGINS)) {
    const normalized = normalizeOrigin(origin);
    if (normalized) allowedOrigins.add(normalized);
  }

  return { hostRules, allowedOrigins };
}

export function isHostAllowed(hostHeader: string | undefined, config: SecurityConfig): boolean {
  const parsed = parseHostHeader(hostHeader);
  if (!parsed) return false;
  return config.hostRules.some(
    (rule) =>
      rule.hostname === parsed.hostname &&
      (rule.port === null || rule.port === parsed.port),
  );
}

export function isOriginAllowed(
  originHeader: string | undefined,
  config: SecurityConfig,
): boolean {
  // Non-browser clients (OBS, Streamer.bot, curl, the desktop shell, Twitch
  // webhooks) may omit Origin. Browser requests that send it must match.
  if (originHeader === undefined || originHeader === '') return true;
  const normalized = normalizeOrigin(originHeader);
  if (!normalized) return false;
  if (config.allowedOrigins.has(normalized)) return true;
  try {
    const url = new URL(normalized);
    if (url.origin !== normalized) return false;
    const hostname = url.hostname.toLowerCase();
    const port = effectivePort(url);
    return config.hostRules.some(
      (rule) =>
        rule.hostname === hostname && (rule.port === null || rule.port === port),
    );
  } catch {
    return false;
  }
}

function splitEnvList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseHostRule(raw: string): HostRule | null {
  const value = raw.trim().toLowerCase();
  if (!value) return null;
  // Accept "host", "host:port", "[::1]" and "[::1]:port".
  const parsed = parseHostHeader(value);
  if (!parsed) return null;
  return { hostname: parsed.hostname, port: parsed.port };
}

interface ParsedHost {
  hostname: string;
  port: string | null;
}

function parseHostHeader(raw: string | undefined): ParsedHost | null {
  if (!raw) return null;
  const value = raw.trim().toLowerCase();
  if (!value) return null;

  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    if (end < 0) return null;
    const hostname = value.slice(0, end + 1);
    const rest = value.slice(end + 1);
    if (!rest) return { hostname, port: null };
    if (!rest.startsWith(':')) return null;
    const port = rest.slice(1);
    if (!isValidPort(port)) return null;
    return { hostname, port };
  }

  const firstColon = value.indexOf(':');
  if (firstColon < 0) return { hostname: value, port: null };
  if (value.indexOf(':', firstColon + 1) >= 0) {
    // Bare IPv6 without brackets is ambiguous as a Host header; reject.
    return null;
  }
  const hostname = value.slice(0, firstColon);
  const port = value.slice(firstColon + 1);
  if (!hostname || !isValidPort(port)) return null;
  return { hostname, port };
}

function isValidPort(value: string): boolean {
  if (!/^\d{1,5}$/.test(value)) return false;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 65535;
}

function normalizeOrigin(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.pathname !== '/' || url.search || url.hash) return null;
    return url.origin.toLowerCase();
  } catch {
    return null;
  }
}

function effectivePort(url: URL): string {
  if (url.port) return url.port;
  return url.protocol === 'https:' ? '443' : '80';
}
