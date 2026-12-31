const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_WINDOW_MS = 5 * 60 * 1000;

/**
 * Small in-memory attempt limiter for login/setup. Since SMB is a single admin
 * app on the LAN, IP-keyed memory state is sufficient.
 */
export class LoginRateLimiter {
  private readonly attempts = new Map<string, number[]>();
  private readonly maxAttempts: number;
  private readonly windowMs: number;

  constructor(maxAttempts = DEFAULT_MAX_ATTEMPTS, windowMs = DEFAULT_WINDOW_MS) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
  }

  /** Returns seconds to wait when blocked, or 0 when allowed. */
  check(ip: string, now = Date.now()): number {
    this.prune(now);
    const entries = (this.attempts.get(ip) ?? []).filter(
      (timestamp) => now - timestamp < this.windowMs,
    );
    if (entries.length === 0) {
      this.attempts.delete(ip);
      return 0;
    }
    this.attempts.set(ip, entries);
    if (entries.length < this.maxAttempts) return 0;
    const oldest = entries[0] ?? now;
    return Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
  }

  recordFailure(ip: string, now = Date.now()): void {
    const entries = (this.attempts.get(ip) ?? []).filter(
      (timestamp) => now - timestamp < this.windowMs,
    );
    entries.push(now);
    this.attempts.set(ip, entries);
  }

  reset(ip: string): void {
    this.attempts.delete(ip);
  }

  private prune(now: number): void {
    if (this.attempts.size < 256) return;
    for (const [ip, entries] of this.attempts) {
      if (entries.every((timestamp) => now - timestamp >= this.windowMs)) {
        this.attempts.delete(ip);
      }
    }
  }
}
