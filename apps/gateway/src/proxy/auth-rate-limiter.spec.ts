import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../app.module.js";
import { AuthRateLimiter, extractClientIp } from "./auth-rate-limiter.js";

async function listenHttpServer(server: Server): Promise<string> {
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Unexpected server address");
  }
  return `http://127.0.0.1:${address.port}`;
}

async function closeHttpServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe("AuthRateLimiter (FR-01-15, FR-23-01)", () => {
  it("enforces per-account limits on login and forgot-password with sliding window recovery", () => {
    let nowMs = 1_700_000_000_000;
    const limiter = new AuthRateLimiter({
      windowMs: 60_000,
      accountMax: 2,
      ipMax: 10,
      sessionMax: 10,
      trustProxyHeaders: false,
      now: () => nowMs,
    });

    const reqA1 = {
      headers: {},
      body: { email: "Owner@Example.Test" },
      socket: { remoteAddress: "198.51.100.1" },
    };
    const reqA2 = {
      headers: {},
      body: { email: "  owner@example.test  " },
      socket: { remoteAddress: "198.51.100.2" },
    };
    const reqB = {
      headers: {},
      body: { email: "collector@example.test" },
      socket: { remoteAddress: "198.51.100.1" },
    };

    expect(limiter.check("/auth/login", reqA1)).toEqual({ allowed: true });
    nowMs += 10_000;
    expect(limiter.check("/auth/login", reqA2)).toEqual({ allowed: true });

    const blocked = limiter.check("/auth/login", reqA2);
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) {
      expect(blocked.retryAfterSeconds).toBe(50);
    }

    // Independent account and independent route remain allowed
    expect(limiter.check("/auth/login", reqB)).toEqual({ allowed: true });
    expect(limiter.check("/auth/forgot-password", reqA1)).toEqual({ allowed: true });
    expect(limiter.check("/auth/forgot-password", reqA1)).toEqual({ allowed: true });
    expect(limiter.check("/auth/forgot-password", reqA1).allowed).toBe(false);

    // Advance past the first login timestamp so one slot opens
    nowMs += 50_001;
    expect(limiter.check("/auth/login", reqA1)).toEqual({ allowed: true });
  });

  it("ignores spoofed forwarding headers unless TRUST_PROXY_HEADERS is enabled", () => {
    const req = {
      headers: {
        "x-forwarded-for": "203.0.113.9, 10.0.0.1",
        "cf-connecting-ip": "203.0.113.7",
      },
      socket: { remoteAddress: "::ffff:127.0.0.1" },
    };

    expect(extractClientIp(req, false)).toBe("127.0.0.1");
    expect(extractClientIp(req, true)).toBe("203.0.113.7");
    expect(
      extractClientIp(
        {
          headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" },
          socket: { remoteAddress: "127.0.0.1" },
        },
        true,
      ),
    ).toBe("203.0.113.9");
  });

  it("bounds bucket count under unique-key floods without losing active protection", () => {
    const limiter = new AuthRateLimiter({
      windowMs: 60_000,
      accountMax: 2,
      ipMax: 100,
      sessionMax: 100,
      trustProxyHeaders: false,
      maxBuckets: 4,
    });

    for (let i = 0; i < 10; i++) {
      expect(
        limiter.check("/auth/login", {
          headers: {},
          body: { email: `user-${i}@example.test` },
          socket: { remoteAddress: `198.51.100.${i + 1}` },
        }),
      ).toEqual({ allowed: true });
    }

    const active = {
      headers: {},
      body: { email: "pinned@example.test" },
      socket: { remoteAddress: "198.51.100.250" },
    };
    expect(limiter.check("/auth/login", active)).toEqual({ allowed: true });
    expect(limiter.check("/auth/login", active)).toEqual({ allowed: true });
    expect(limiter.check("/auth/login", active).allowed).toBe(false);
  });

  describe("Gateway HTTP perimeter enforcement", () => {
    const originalEnv = { ...process.env };
    let authServer: Server;
    let gatewayApp: INestApplication;
    let gatewayOrigin = "";
    let upstreamHits = 0;

    beforeAll(async () => {
      authServer = createServer((req, res) => {
        upstreamHits += 1;
        res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ data: { ok: true }, correlationId: randomUUID() }));
      });
      const authOrigin = await listenHttpServer(authServer);

      process.env = {
        ...originalEnv,
        NODE_ENV: "test",
        AUTH_SERVICE_ORIGIN: authOrigin,
        AUTH_RATE_LIMIT_WINDOW_MS: "60000",
        AUTH_RATE_LIMIT_ACCOUNT_MAX: "2",
        AUTH_RATE_LIMIT_IP_MAX: "4",
        AUTH_RATE_LIMIT_SESSION_MAX: "3",
        TRUST_PROXY_HEADERS: "false",
      };

      gatewayApp = await NestFactory.create(AppModule, { logger: false });
      await gatewayApp.listen(0, "127.0.0.1");
      gatewayOrigin = await gatewayApp.getUrl();
    });

    afterAll(async () => {
      await gatewayApp.close();
      await closeHttpServer(authServer);
      process.env = originalEnv;
    });

    it("returns 429 RATE_LIMITED with Retry-After and blocks upstream calls when limits are exceeded", async () => {
      upstreamHits = 0;

      // 1-2: Per-account login limit (2 allowed)
      for (let i = 0; i < 2; i++) {
        const res = await fetch(`${gatewayOrigin}/api/v1/auth/login`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "alice@example.test", password: "wrong-password" }),
        });
        expect(res.status).toBe(200);
      }
      expect(upstreamHits).toBe(2);

      // 3: Third attempt for same account (different case + spoofed XFF) is blocked before upstream
      const correlationId = randomUUID();
      const blockedAccount = await fetch(`${gatewayOrigin}/api/v1/auth/login`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-correlation-id": correlationId,
          "x-forwarded-for": "203.0.113.55",
        },
        body: JSON.stringify({ email: "ALICE@example.test", password: "wrong-password" }),
      });
      expect(blockedAccount.status).toBe(429);
      expect(blockedAccount.headers.get("cache-control")).toBe("no-store");
      expect(blockedAccount.headers.get("x-correlation-id")).toBe(correlationId);
      expect(Number(blockedAccount.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
      const blockedBody = (await blockedAccount.json()) as {
        error: { code: string; message: string; fieldErrors: unknown[] };
        correlationId: string;
      };
      expect(blockedBody).toEqual({
        error: {
          code: "RATE_LIMITED",
          message: "Too many authentication requests. Please try again later.",
          fieldErrors: [],
        },
        correlationId,
      });
      expect(JSON.stringify(blockedBody).toLowerCase()).not.toContain("alice");
      expect(upstreamHits).toBe(2);

      // 4-5: Two more distinct credential requests hit the IP cap of 4 total allowed
      for (const email of ["bob@example.test", "carol@example.test"]) {
        const res = await fetch(`${gatewayOrigin}/api/v1/auth/login`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.77" },
          body: JSON.stringify({ email, password: "wrong-password" }),
        });
        expect(res.status).toBe(200);
      }
      expect(upstreamHits).toBe(4);

      // 6: Fifth credential request from same socket IP is blocked even with a brand-new email and spoofed XFF
      const blockedIp = await fetch(`${gatewayOrigin}/api/v1/auth/forgot-password`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.99" },
        body: JSON.stringify({ email: "dave@example.test" }),
      });
      expect(blockedIp.status).toBe(429);
      expect(upstreamHits).toBe(4);

      // 7: Session bucket (/auth/refresh) is tracked separately (limit 3)
      for (let i = 0; i < 3; i++) {
        const res = await fetch(`${gatewayOrigin}/api/v1/auth/refresh`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ refreshToken: "synthetic-refresh-token-value" }),
        });
        expect(res.status).toBe(200);
      }
      expect(upstreamHits).toBe(7);

      const blockedSession = await fetch(`${gatewayOrigin}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: "synthetic-refresh-token-value" }),
      });
      expect(blockedSession.status).toBe(429);
      expect(upstreamHits).toBe(7);
    });
  });
});
