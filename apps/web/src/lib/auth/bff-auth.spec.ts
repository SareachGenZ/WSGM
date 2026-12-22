import { Worker } from "node:worker_threads";
import { resolve as resolvePath } from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { encode } from "next-auth/jwt";
import { POST as logoutRoute } from "@/app/api/bff/logout/route";
import { filterVisibleNavItems } from "@/components/shell/nav-config";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { EncryptedKvBffTokenStore, InMemoryBffTokenStore } from "@/lib/auth/bff-token-store";
import {
  assertSameOriginMutation,
  CsrfOriginError,
  sanitizeCallbackUrl,
  shouldUseSecureSessionCookie,
} from "@/lib/auth/security";
import { parseWebServerEnv } from "@/lib/env";

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : undefined;
}

describe("Auth.js BFF security, token custody, and shell guards (WG-S2-07)", () => {
  const originalEnv = { ...process.env };
  const secret = "wgms-web-test-auth-secret-minimum-32-chars-ok";

  afterEach(() => {
    process.env = { ...originalEnv };
    const globalObj = globalThis as Record<symbol, Map<string, unknown> | undefined>;
    globalObj[Symbol.for("wgms.web.bffTokenStore")]?.clear();
  });

  it("blocks open redirects, cross-origin CSRF mutations, and insecure production cookies", () => {
    expect(sanitizeCallbackUrl("/dashboard")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("/events/123?tab=gifts")).toBe("/events/123?tab=gifts");
    expect(sanitizeCallbackUrl("https://evil.example/phish")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("//evil.example/phish")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("/\\evil.example")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("javascript:alert(1)")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("/login?next=/dashboard")).toBe("/dashboard");

    const prodEnv = parseWebServerEnv({
      NODE_ENV: "production",
      AUTH_SECRET: secret,
      AUTH_URL: "https://app.wgms.test",
      BFF_SESSION_KV_URL: "https://kv.example.test",
      BFF_SESSION_KV_TOKEN: "synthetic-kv-token",
      API_GATEWAY_URL: "https://api.wgms.test",
    });

    expect(shouldUseSecureSessionCookie(prodEnv)).toBe(true);
    expect(
      shouldUseSecureSessionCookie(
        parseWebServerEnv({ NODE_ENV: "development", AUTH_SECRET: secret }),
      ),
    ).toBe(false);

    expect(() =>
      assertSameOriginMutation(
        {
          method: "POST",
          headers: new Headers({ origin: "https://evil.example" }),
        },
        prodEnv,
      ),
    ).toThrow(CsrfOriginError);

    expect(() =>
      assertSameOriginMutation(
        {
          method: "POST",
          headers: new Headers(),
        },
        prodEnv,
      ),
    ).toThrow(CsrfOriginError);

    expect(() =>
      assertSameOriginMutation(
        {
          method: "POST",
          headers: new Headers({ origin: "https://app.wgms.test" }),
        },
        prodEnv,
      ),
    ).not.toThrow();
  });

  it("encrypts KV tokens, coordinates independent BFF workers, and filters admin navigation", async () => {
    const kvValues = new Map<string, string>();
    let rotations = 0;
    const kvServer = createServer(async (req, res) => {
      if (req.url === "/rotate") {
        rotations++;
        await new Promise((resolve) => setTimeout(resolve, 150));
        res.end("rotated");
        return;
      }
      const command = await readJson(req);
      if (!Array.isArray(command)) {
        res.writeHead(400).end();
        return;
      }
      const [operation, key, value] = command;
      let result: unknown;
      if (operation === "SET") {
        kvValues.set(key, value);
        result = "OK";
      } else if (operation === "GET") {
        result = kvValues.get(key) ?? null;
      } else if (operation === "DEL") {
        result = Number(kvValues.delete(key));
      } else if (operation === "EVAL") {
        const [, , , sessionKey, expected, next] = command;
        result = Number(kvValues.get(sessionKey) === expected);
        if (result === 1) {
          if (next === "") kvValues.delete(sessionKey);
          else kvValues.set(sessionKey, next);
        }
      } else {
        res.writeHead(400).end();
        return;
      }
      res.end(JSON.stringify({ result }));
    });
    await new Promise<void>((resolve) => kvServer.listen(0, "127.0.0.1", resolve));
    const kvOrigin = `http://127.0.0.1:${(kvServer.address() as AddressInfo).port}`;

    try {
      const kvStore = new EncryptedKvBffTokenStore({
        kvUrl: kvOrigin,
        kvToken: "kv-secret-token-value",
        secret,
      });
      const bffSessionId = randomUUID();
      await kvStore.set({
        bffSessionId,
        userId: randomUUID(),
        sid: randomUUID(),
        accessToken: "plaintext-access-token-must-be-sealed",
        refreshToken: "plaintext-refresh-token-must-be-sealed",
        accessExpiresAtMs: Date.now() + 600_000,
        refreshExpiresAtMs: Date.now() + 3_600_000,
      });

      const storedRaw = Array.from(kvValues.values())[0] ?? "";
      expect(storedRaw).not.toContain("plaintext-access-token");
      expect(storedRaw).not.toContain("plaintext-refresh-token");

      const decoded = await kvStore.get(bffSessionId);
      expect(decoded?.accessToken).toBe("plaintext-access-token-must-be-sealed");
      if (!decoded) throw new Error("Missing synthetic BFF session");
      // Separate JS runtimes cannot share the in-process single-flight map.
      const workerSource = `
        const { workerData, parentPort } = require("node:worker_threads");
        (async () => {
          const { EncryptedKvBffTokenStore } = await import(workerData.moduleUrl);
          const store = new EncryptedKvBffTokenStore(workerData.options);
          const result = await store.refresh(workerData.record, async (record) => {
            await fetch(workerData.options.kvUrl + "/rotate", { method: "POST" });
            return { ...record, accessToken: "rotated-access", refreshToken: "rotated-refresh" };
          });
          parentPort.postMessage(result?.accessToken);
        })().catch(error => { throw error });
      `;
      const runWorker = () =>
        new Promise<string>((resolve, reject) => {
          const worker = new Worker(workerSource, {
            eval: true,
            workerData: {
              options: { kvUrl: kvOrigin, kvToken: "kv-secret-token-value", secret },
              record: decoded,
              moduleUrl: pathToFileURL(resolvePath(__dirname, "bff-token-store.ts")).href,
            },
          });
          worker.once("error", reject);
          worker.once("message", resolve);
        });
      expect(await Promise.all([runWorker(), runWorker()])).toEqual([
        "rotated-access",
        "rotated-access",
      ]);
      expect(rotations).toBe(1);
      const latest = await kvStore.get(bffSessionId);
      if (!latest) throw new Error("Missing rotated BFF session");
      // Logout during the issuer request takes precedence over late publication.
      expect(
        await kvStore.refresh(latest, async () => {
          await kvStore.delete(bffSessionId);
          return latest;
        }),
      ).toBeNull();
      expect(await kvStore.get(bffSessionId)).toBeNull();
    } finally {
      await new Promise<void>((resolve) => kvServer.close(() => resolve()));
    }

    const memberNav = filterVisibleNavItems([]).map((item) => item.id);
    expect(memberNav).not.toContain("admin-users");
    expect(memberNav).not.toContain("admin-roles");

    const adminNav = filterVisibleNavItems(["users.manage", "roles.read"]).map((item) => item.id);
    expect(adminNav).toContain("admin-users");
    expect(adminNav).toContain("admin-roles");
    expect(adminNav).not.toContain("admin-settings");
    expect(adminNav).not.toContain("admin-audit");
    expect(filterVisibleNavItems(["audit.read.platform"]).map((item) => item.href)).toContain(
      "/admin/audit",
    );
    expect(
      filterVisibleNavItems(["settings.platform.manage"])
        .filter((item) => item.section === "admin")
        .map((item) => item.href),
    ).toEqual(["/admin/settings"]);
  });

  it("serializes concurrent token refresh, fails closed on revocation, and clears cookies on logout", async () => {
    const userId = randomUUID();
    const sid = randomUUID();
    const bffSessionId = randomUUID();
    let refreshCount = 0;
    let logoutCalled = false;
    let revoked = false;
    let upstreamOutage = false;

    const gatewayServer: Server = createServer(async (req, res) => {
      if (upstreamOutage) {
        res.destroy();
        return;
      }
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (req.method === "POST" && url.pathname === "/api/v1/auth/refresh") {
        refreshCount += 1;
        await readJson(req);
        await new Promise((r) => setTimeout(r, 25));
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            data: {
              accessToken: "fresh-access-token-v2",
              refreshToken: "fresh-refresh-token-v2",
              tokenType: "Bearer",
              expiresIn: 600,
              refreshExpiresIn: 604800,
              sessionId: sid,
            },
          }),
        );
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/v1/me") {
        if (revoked || req.headers.authorization !== "Bearer fresh-access-token-v2") {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { code: "UNAUTHENTICATED", message: "Revoked" } }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            data: {
              id: userId,
              emailNormalized: "owner@example.test",
              displayName: "Event Owner",
              status: "ACTIVE",
              authzVersion: 1,
            },
          }),
        );
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/v1/me/permissions") {
        if (revoked || req.headers.authorization !== "Bearer fresh-access-token-v2") {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { code: "UNAUTHENTICATED", message: "Revoked" } }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            data: {
              userId,
              authzVersion: 1,
              platformPermissions: [],
            },
          }),
        );
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/v1/auth/logout") {
        logoutCalled = true;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ data: { loggedOut: true } }));
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => gatewayServer.listen(0, "127.0.0.1", resolve));
    const gatewayOrigin = `http://127.0.0.1:${(gatewayServer.address() as AddressInfo).port}`;

    try {
      const mutableEnv = process.env as Record<string, string | undefined>;
      mutableEnv.AUTH_SECRET = secret;
      mutableEnv.API_GATEWAY_URL = gatewayOrigin;

      const store = new InMemoryBffTokenStore();
      await store.set({
        bffSessionId,
        userId,
        sid,
        accessToken: "expiring-access-token-v1",
        refreshToken: "initial-refresh-token-v1",
        accessExpiresAtMs: Date.now() - 1000,
        refreshExpiresAtMs: Date.now() + 600_000,
      });

      const cookieValue = await encode({
        token: { sub: userId, name: "Event Owner", bffSessionId },
        secret,
        salt: "authjs.session-token",
      });
      const cookieHeader = `authjs.session-token=${cookieValue}`;

      // 3 concurrent calls must trigger exactly 1 refresh rotation.
      const results = await Promise.all([
        getVerifiedBffSession({ cookieHeader }),
        getVerifiedBffSession({ cookieHeader }),
        getVerifiedBffSession({ cookieHeader }),
      ]);
      expect(refreshCount).toBe(1);
      for (const result of results) {
        expect(result.status).toBe("authenticated");
        if (result.status === "authenticated") {
          expect(result.user.id).toBe(userId);
          expect(result.user.displayName).toBe("Event Owner");
        }
      }

      // Cross-origin CSRF logout must be rejected with 403 without deleting session.
      const csrfLogout = await logoutRoute(
        new Request("http://127.0.0.1:3000/api/bff/logout", {
          method: "POST",
          headers: {
            host: "127.0.0.1:3000",
            origin: "https://attacker.example",
            cookie: cookieHeader,
          },
        }),
      );
      expect(csrfLogout.status).toBe(403);
      expect(await store.get(bffSessionId)).not.toBeNull();

      // Same-origin logout revokes server tokens and expires cookies.
      const validLogout = await logoutRoute(
        new Request("http://127.0.0.1:3000/api/bff/logout", {
          method: "POST",
          headers: {
            host: "127.0.0.1:3000",
            origin: "http://127.0.0.1:3000",
            cookie: cookieHeader,
          },
        }),
      );
      expect(validLogout.status).toBe(200);
      expect(logoutCalled).toBe(true);
      expect(await store.get(bffSessionId)).toBeNull();
      expect(validLogout.headers.get("set-cookie")).toContain("Max-Age=0");

      // Missing server store entry fails closed as unauthenticated.
      const afterLogout = await getVerifiedBffSession({ cookieHeader });
      expect(afterLogout.status).toBe("unauthenticated");

      // Re-seed valid non-expiring record and simulate upstream outage -> fail closed unavailable.
      await store.set({
        bffSessionId,
        userId,
        sid,
        accessToken: "fresh-access-token-v2",
        refreshToken: "fresh-refresh-token-v2",
        accessExpiresAtMs: Date.now() + 300_000,
        refreshExpiresAtMs: Date.now() + 600_000,
      });
      upstreamOutage = true;
      const outageSession = await getVerifiedBffSession({ cookieHeader });
      expect(outageSession.status).toBe("unavailable");

      // Simulate backend revocation -> purges store and marks unauthenticated.
      upstreamOutage = false;
      revoked = true;
      const revokedSession = await getVerifiedBffSession({ cookieHeader });
      expect(revokedSession.status).toBe("unauthenticated");
      expect(await store.get(bffSessionId)).toBeNull();
    } finally {
      await new Promise<void>((resolve) => gatewayServer.close(() => resolve()));
    }
  });
});
