import { createHash } from "node:crypto";

export interface AuthRateLimitRequest {
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body?: unknown;
  readonly ip?: string;
  readonly socket?: { readonly remoteAddress?: string | undefined };
}

export interface AuthRateLimiterOptions {
  readonly windowMs: number;
  readonly accountMax: number;
  readonly ipMax: number;
  readonly sessionMax: number;
  readonly trustProxyHeaders: boolean;
  readonly maxBuckets?: number;
  readonly now?: () => number;
}

export type AuthRateLimitDecision =
  { readonly allowed: true } | { readonly allowed: false; readonly retryAfterSeconds: number };

const SESSION_PATHS = new Set<string>(["/auth/refresh", "/auth/logout"]);
const ACCOUNT_SCOPED_PATHS = new Set<string>(["/auth/login", "/auth/forgot-password"]);

function firstHeaderValue(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeIp(raw: string | undefined): string {
  if (!raw) return "unknown";
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^::ffff:/, "");
  return cleaned.length > 0 ? cleaned.slice(0, 128) : "unknown";
}

export function extractClientIp(req: AuthRateLimitRequest, trustProxyHeaders: boolean): string {
  if (trustProxyHeaders) {
    const cfIp = firstHeaderValue(req.headers["cf-connecting-ip"]);
    if (cfIp) return normalizeIp(cfIp);
    const xff = firstHeaderValue(req.headers["x-forwarded-for"]);
    if (xff) {
      const firstHop = xff.split(",")[0]?.trim();
      if (firstHop) return normalizeIp(firstHop);
    }
  }
  return normalizeIp(req.socket?.remoteAddress ?? req.ip);
}

function extractAccountHash(subPath: string, body: unknown): string | null {
  if (!ACCOUNT_SCOPED_PATHS.has(subPath)) return null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const email = (body as Record<string, unknown>).email;
  if (typeof email !== "string") return null;
  const normalized = email.trim().toLowerCase();
  if (normalized.length === 0) return null;
  return createHash("sha256").update(normalized).digest("hex");
}

/**
 * Bounded sliding-window perimeter rate limiter for public authentication endpoints (FR-01-15, FR-23-01).
 * Keys are hashed for account identifiers so raw emails are never retained or logged.
 */
export class AuthRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxBuckets: number;
  private readonly now: () => number;

  constructor(private readonly options: AuthRateLimiterOptions) {
    this.maxBuckets = options.maxBuckets ?? 10_000;
    this.now = options.now ?? (() => Date.now());
  }

  check(subPath: string, req: AuthRateLimitRequest): AuthRateLimitDecision {
    const currentMs = this.now();
    const cutoff = currentMs - this.options.windowMs;
    const isSession = SESSION_PATHS.has(subPath);
    const group = isSession ? "session" : "credential";
    const clientIp = extractClientIp(req, this.options.trustProxyHeaders);

    const checks: Array<{ key: string; limit: number }> = [
      {
        key: `${group}:ip:${clientIp}`,
        limit: isSession ? this.options.sessionMax : this.options.ipMax,
      },
    ];

    const accountHash = extractAccountHash(subPath, req.body);
    if (accountHash) {
      checks.push({
        key: `${subPath}:acct:${accountHash}`,
        limit: this.options.accountMax,
      });
    }

    let maxRetryMs = 0;
    const activeEntries: Array<{ key: string; timestamps: number[] }> = [];

    for (const { key, limit } of checks) {
      const existing = this.buckets.get(key);
      const timestamps = existing ? existing.filter((ts) => ts > cutoff) : [];
      if (timestamps.length === 0) {
        this.buckets.delete(key);
      } else {
        this.buckets.set(key, timestamps);
      }

      if (timestamps.length >= limit) {
        const oldest = timestamps[0] ?? currentMs;
        const waitMs = Math.max(1000, oldest + this.options.windowMs - currentMs);
        if (waitMs > maxRetryMs) {
          maxRetryMs = waitMs;
        }
      }
      activeEntries.push({ key, timestamps });
    }

    if (maxRetryMs > 0) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(maxRetryMs / 1000)),
      };
    }

    for (const { key, timestamps } of activeEntries) {
      if (!this.buckets.has(key) && this.buckets.size >= this.maxBuckets) {
        this.pruneExpired(cutoff);
        if (this.buckets.size >= this.maxBuckets) {
          const oldestKey = this.buckets.keys().next().value;
          if (oldestKey !== undefined) {
            this.buckets.delete(oldestKey);
          }
        }
      }
      timestamps.push(currentMs);
      this.buckets.set(key, timestamps);
    }

    return { allowed: true };
  }

  private pruneExpired(cutoff: number): void {
    for (const [key, timestamps] of this.buckets.entries()) {
      const kept = timestamps.filter((ts) => ts > cutoff);
      if (kept.length === 0) {
        this.buckets.delete(key);
      } else {
        this.buckets.set(key, kept);
      }
    }
  }
}
