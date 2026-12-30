import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { resolve } from "node:path";

const authRequire = createRequire(resolve(process.cwd(), "apps/auth-service/package.json"));
const userRequire = createRequire(resolve(process.cwd(), "apps/user-service/package.json"));
const webRequire = createRequire(resolve(process.cwd(), "apps/web/package.json"));
const { PrismaClient: AuthPrismaClient } = authRequire("./generated/prisma/index.js");
const { PrismaClient: UserPrismaClient } = userRequire("./generated/prisma/index.js");
const argon2 = authRequire("argon2");
const nextBin = webRequire.resolve("next/dist/bin/next");

function reservePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("Failed to allocate port")));
        return;
      }
      const { port } = addr;
      server.close((err) => (err ? reject(err) : resolvePort(port)));
    });
  });
}

function startProcess(name, cwd, command, args, env) {
  const tail = [];
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const append = (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (line.trim()) {
        tail.push(line);
        if (tail.length > 25) tail.shift();
      }
    }
  };
  child.stdout?.on("data", append);
  child.stderr?.on("data", append);
  return { name, child, tail };
}

async function waitForReady(proc, url) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (proc.child.exitCode !== null) {
      throw new Error(
        `${proc.name} exited early (${proc.child.exitCode}):\n${proc.tail.join("\n")}`,
      );
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      if (res.status === 200) return;
    } catch {
      // Retry until ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${proc.name}:\n${proc.tail.join("\n")}`);
}

async function stopProcess(proc) {
  if (!proc || proc.child.exitCode !== null) return;
  await new Promise((resolveStop) => {
    const timer = setTimeout(() => {
      try {
        proc.child.kill("SIGKILL");
      } catch {
        // Ignore
      }
      resolveStop();
    }, 3_000);
    proc.child.once("exit", () => {
      clearTimeout(timer);
      resolveStop();
    });
    try {
      proc.child.kill("SIGTERM");
    } catch {
      clearTimeout(timer);
      resolveStop();
    }
  });
}

function collectCookies(jar, response) {
  const setCookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
  for (const raw of setCookies) {
    const pair = raw.split(";")[0];
    const eq = pair.indexOf("=");
    if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
}

function formatCookieHeader(jar) {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

async function attemptWebSignIn(webOrigin, email, password) {
  const jar = new Map();
  const csrfRes = await fetch(`${webOrigin}/api/auth/csrf`, { redirect: "manual" });
  assert.equal(csrfRes.status, 200);
  collectCookies(jar, csrfRes);
  const { csrfToken } = await csrfRes.json();

  const body = new URLSearchParams({
    csrfToken,
    email,
    password,
    callbackUrl: `${webOrigin}/dashboard`,
    redirect: "false",
  });
  const loginRes = await fetch(`${webOrigin}/api/auth/callback/credentials`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      cookie: formatCookieHeader(jar),
      origin: webOrigin,
    },
    body: body.toString(),
    redirect: "manual",
  });
  collectCookies(jar, loginRes);
  const hasSessionCookie =
    jar.has("authjs.session-token") || jar.has("__Secure-authjs.session-token");
  return { status: loginRes.status, location: loginRes.headers.get("location"), hasSessionCookie };
}

function assertRateLimitedEnvelope(res, body, correlationId, forbiddenMarkers) {
  assert.equal(res.status, 429, `Expected 429, got ${res.status}`);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-correlation-id"), correlationId);
  const retryAfter = Number(res.headers.get("retry-after"));
  assert.ok(Number.isInteger(retryAfter) && retryAfter >= 1, "Expected integer Retry-After >= 1");
  assert.deepEqual(body, {
    error: {
      code: "RATE_LIMITED",
      message: "Too many authentication requests. Please try again later.",
      fieldErrors: [],
    },
    correlationId,
  });
  const serialized = JSON.stringify(body).toLowerCase();
  for (const marker of forbiddenMarkers) {
    assert.ok(!serialized.includes(marker.toLowerCase()), `Leaked marker ${marker} in 429 body`);
  }
}

async function main() {
  const authUrl = process.env.WGMS_TEST_AUTH_URL;
  const userUrl = process.env.WGMS_TEST_USER_URL;
  if (!authUrl || !userUrl) {
    throw new Error(
      "Set WGMS_TEST_AUTH_URL and WGMS_TEST_USER_URL (run via verify-s11-01.mjs --rate-limit)",
    );
  }

  const authPrisma = new AuthPrismaClient({ datasources: { db: { url: authUrl } } });
  const userPrisma = new UserPrismaClient({ datasources: { db: { url: userUrl } } });
  const spawned = [];

  try {
    const suffix = randomUUID().slice(0, 8);
    const targetId = randomUUID();
    const bystanderId = randomUUID();
    const targetEmail = `s11-ratelimit-target-${suffix}@example.test`;
    const bystanderEmail = `s11-ratelimit-bystander-${suffix}@example.test`;
    const missingEmail = `s11-ratelimit-missing-${suffix}@example.test`;
    const password = "RateLimit#Synthetic2026!";
    const wrongPassword = "WrongPassword#Synthetic2026!";
    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });

    for (const [id, email, name] of [
      [targetId, targetEmail, "Synthetic Target"],
      [bystanderId, bystanderEmail, "Synthetic Bystander"],
    ]) {
      await userPrisma.user.create({
        data: {
          id,
          emailNormalized: email.toLowerCase(),
          displayName: name,
          status: "ACTIVE",
        },
      });
      await authPrisma.credential.create({
        data: { id: randomUUID(), userId: id, passwordHash, verifiedAt: new Date(), version: 1 },
      });
    }

    const { privateKey } = generateKeyPairSync("ed25519");
    const signingKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const internalToken = randomBytes(32).toString("hex");
    const authSecret = randomBytes(32).toString("hex");

    const [userPort, authPort, gatewayPort, webPort] = await Promise.all([
      reservePort(),
      reservePort(),
      reservePort(),
      reservePort(),
    ]);
    const userOrigin = `http://127.0.0.1:${userPort}`;
    const authOrigin = `http://127.0.0.1:${authPort}`;
    const gatewayOrigin = `http://127.0.0.1:${gatewayPort}`;
    const webOrigin = `http://127.0.0.1:${webPort}`;

    const userProc = startProcess(
      "user-service",
      resolve(process.cwd(), "apps/user-service"),
      process.execPath,
      [resolve(process.cwd(), "apps/user-service/dist/main.js")],
      {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(userPort),
        SERVICE_NAME: "user-service",
        LOG_LEVEL: "warn",
        USER_DATABASE_URL: userUrl,
        INTERNAL_SERVICE_TOKEN: internalToken,
      },
    );
    spawned.push(userProc);
    await waitForReady(userProc, `${userOrigin}/health/ready`);

    const authProc = startProcess(
      "auth-service",
      resolve(process.cwd(), "apps/auth-service"),
      process.execPath,
      [resolve(process.cwd(), "apps/auth-service/dist/main.js")],
      {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(authPort),
        SERVICE_NAME: "auth-service",
        LOG_LEVEL: "warn",
        AUTH_DATABASE_URL: authUrl,
        USER_SERVICE_ORIGIN: userOrigin,
        INTERNAL_SERVICE_TOKEN: internalToken,
        JWT_ISSUER: authOrigin,
        JWT_AUDIENCE: "wgms-api",
        JWT_SIGNING_PRIVATE_KEY_PEM: signingKeyPem,
      },
    );
    spawned.push(authProc);
    await waitForReady(authProc, `${authOrigin}/health/ready`);

    // Boot Gateway with production default limits (10/account, 30/IP, 60/session, TRUST_PROXY_HEADERS=false)
    const gatewayProc = startProcess(
      "gateway",
      resolve(process.cwd(), "apps/gateway"),
      process.execPath,
      [resolve(process.cwd(), "apps/gateway/dist/main.js")],
      {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(gatewayPort),
        SERVICE_NAME: "gateway",
        LOG_LEVEL: "warn",
        AUTH_SERVICE_ORIGIN: authOrigin,
        USER_SERVICE_ORIGIN: userOrigin,
        JWKS_URL: `${authOrigin}/.well-known/jwks.json`,
        JWT_ISSUER: authOrigin,
        JWT_AUDIENCE: "wgms-api",
        INTERNAL_SERVICE_TOKEN: internalToken,
      },
    );
    spawned.push(gatewayProc);
    await waitForReady(gatewayProc, `${gatewayOrigin}/health/ready`);

    const webProc = startProcess(
      "web",
      resolve(process.cwd(), "apps/web"),
      process.execPath,
      [nextBin, "start", "-H", "127.0.0.1", "-p", String(webPort)],
      {
        NODE_ENV: "production",
        AUTH_SECRET: authSecret,
        AUTH_URL: webOrigin,
        AUTH_TRUST_HOST: "true",
        API_GATEWAY_URL: gatewayOrigin,
      },
    );
    spawned.push(webProc);
    await waitForReady(webProc, `${webOrigin}/api/health/ready`);

    // 1. Existing synthetic account hits per-account login cap on attempt 11
    for (let i = 0; i < 10; i++) {
      const res = await fetch(`${gatewayOrigin}/api/v1/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: targetEmail, password: wrongPassword }),
      });
      assert.equal(res.status, 401, `Expected 401 on login attempt ${i + 1}, got ${res.status}`);
    }

    const targetCid = randomUUID();
    const targetBlocked = await fetch(`${gatewayOrigin}/api/v1/auth/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-correlation-id": targetCid,
        "x-forwarded-for": "203.0.113.10",
      },
      body: JSON.stringify({ email: targetEmail.toUpperCase(), password }),
    });
    assertRateLimitedEnvelope(targetBlocked, await targetBlocked.json(), targetCid, [
      targetEmail,
      password,
      wrongPassword,
    ]);
    console.log("PASS per-account /auth/login rate limit (429 + Retry-After, no PII)");

    // 2. Web BFF fails closed when Gateway returns 429 (even with valid password)
    const webAttempt = await attemptWebSignIn(webOrigin, targetEmail, password);
    assert.equal(
      webAttempt.hasSessionCookie,
      false,
      "Rate-limited BFF sign-in must not grant session",
    );
    console.log("PASS Web BFF fail-closed sign-in under Gateway 429");

    // 3. Unaffected synthetic account can still sign in while target account is throttled
    const bystanderLogin = await fetch(`${gatewayOrigin}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: bystanderEmail, password }),
    });
    assert.equal(bystanderLogin.status, 200, "Unaffected account should still authenticate");
    const bystanderTokens = (await bystanderLogin.json()).data;
    assert.ok(bystanderTokens.refreshToken);
    console.log("PASS unaffected account remains accessible under targeted account throttle");

    // 4. Non-existent account receives identical 429 envelope on attempt 11 (no enumeration)
    for (let i = 0; i < 10; i++) {
      const res = await fetch(`${gatewayOrigin}/api/v1/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: missingEmail, password: wrongPassword }),
      });
      assert.equal(res.status, 401, `Expected 401 for missing account attempt ${i + 1}`);
    }
    const missingCid = randomUUID();
    const missingBlocked = await fetch(`${gatewayOrigin}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-correlation-id": missingCid },
      body: JSON.stringify({ email: missingEmail, password: wrongPassword }),
    });
    assertRateLimitedEnvelope(missingBlocked, await missingBlocked.json(), missingCid, [
      missingEmail,
    ]);
    console.log("PASS enumeration-safe 429 parity for non-existent account");

    // 5. Credential per-IP cap (30 total allowed across IP; 21 used so far) blocks attempt 31 even with spoofed XFF
    for (let i = 0; i < 9; i++) {
      const res = await fetch(`${gatewayOrigin}/api/v1/auth/forgot-password`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": `203.0.113.${100 + i}`,
        },
        body: JSON.stringify({ email: `s11-ip-probe-${i}-${suffix}@example.test` }),
      });
      assert.equal(
        res.status,
        202,
        `Expected 202 on forgot-password probe ${i + 1}, got ${res.status}`,
      );
    }
    const ipCid = randomUUID();
    const ipBlocked = await fetch(`${gatewayOrigin}/api/v1/auth/forgot-password`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-correlation-id": ipCid,
        "x-forwarded-for": "203.0.113.250",
      },
      body: JSON.stringify({ email: `s11-ip-blocked-${suffix}@example.test` }),
    });
    assertRateLimitedEnvelope(ipBlocked, await ipBlocked.json(), ipCid, [suffix]);
    console.log("PASS per-IP credential limit (30/60s) resists X-Forwarded-For spoofing");

    // 6. Session bucket (/auth/refresh) is independent and enforces 60/60s
    const refreshOk = await fetch(`${gatewayOrigin}/api/v1/auth/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: bystanderTokens.refreshToken }),
    });
    assert.equal(
      refreshOk.status,
      200,
      "Session refresh should remain available when credential bucket is full",
    );

    for (let i = 0; i < 59; i++) {
      const res = await fetch(`${gatewayOrigin}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: "synthetic-invalid-refresh-token-value" }),
      });
      assert.equal(res.status, 401, `Expected 401 on refresh probe ${i + 2}, got ${res.status}`);
    }
    const sessionCid = randomUUID();
    const sessionBlocked = await fetch(`${gatewayOrigin}/api/v1/auth/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-correlation-id": sessionCid },
      body: JSON.stringify({ refreshToken: "synthetic-invalid-refresh-token-value" }),
    });
    assertRateLimitedEnvelope(sessionBlocked, await sessionBlocked.json(), sessionCid, []);
    console.log("PASS per-IP session endpoint rate limit (60/60s)");
  } finally {
    await Promise.all(spawned.map((proc) => stopProcess(proc)));
    await authPrisma.$disconnect();
    await userPrisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
