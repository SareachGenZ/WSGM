import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { resolve } from "node:path";

const SERVICES = [
  "auth",
  "user",
  "event",
  "guest",
  "invitation",
  "gift",
  "collection",
  "reporting",
  "notification",
  "file",
  "audit",
];

const STARTUP_TIMEOUT_MS = 30_000;
const REQUEST_TIMEOUT_MS = 3_000;
const SHUTDOWN_WAIT_MS = 3_000;

function resolvePath(...segments) {
  return resolve(process.cwd(), ...segments);
}

function assertExists(targetPath, hint) {
  if (!existsSync(targetPath)) {
    throw new Error(`Missing required artifact at ${targetPath}. ${hint}`);
  }
}

function parseEnvFile(filePath) {
  const result = {};
  const lines = readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    const value = line.slice(eqIndex + 1).trim();
    result[key] = value;
  }
  return result;
}

function reserveLoopbackPort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => reject(new Error("Failed to allocate ephemeral loopback port")));
        return;
      }
      const { port } = address;
      server.close((error) => {
        if (error) reject(error);
        else resolvePort(port);
      });
    });
  });
}

async function reserveUniquePorts(count) {
  const ports = new Set();
  while (ports.size < count) {
    ports.add(await reserveLoopbackPort());
  }
  return Array.from(ports);
}

function startProcess(name, command, args, cwd, envOverrides) {
  const outputTail = [];
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...envOverrides },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  const appendLines = (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (line.trim()) {
        outputTail.push(line);
        if (outputTail.length > 20) outputTail.shift();
      }
    }
  };
  child.stdout?.on("data", appendLines);
  child.stderr?.on("data", appendLines);

  return { name, child, outputTail };
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    ...options,
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { response, text, json };
}

async function waitForHttpReady(proc, url, validate) {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  let lastError = "service did not respond before timeout";

  while (Date.now() < deadline) {
    if (proc.child.exitCode !== null) {
      const logs = proc.outputTail.join(" | ");
      throw new Error(
        `${proc.name} exited prematurely with code ${proc.child.exitCode}${logs ? `: ${logs}` : ""}`,
      );
    }
    try {
      const result = await fetchJson(url);
      if (validate(result)) {
        return result;
      }
      lastError = `HTTP ${result.response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${proc.name} at ${url} (${lastError})`);
}

async function stopProcess(proc) {
  const { child } = proc;
  if (child.exitCode !== null || child.signalCode !== null) return;

  await new Promise((resolveStop) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        clearTimeout(forceTimer);
        resolveStop();
      }
    };
    child.once("exit", finish);
    try {
      child.kill("SIGTERM");
    } catch {
      finish();
    }
    const forceTimer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        try {
          child.kill("SIGKILL");
        } catch {
          // Process already exited.
        }
      }
      setTimeout(finish, 250);
    }, SHUTDOWN_WAIT_MS);
  });
}

async function main() {
  const buildHint = "Run `pnpm run build` first.";
  const provisionHint = "Start local Compose PostgreSQL and run `pnpm run db:provision:local`.";

  const gatewayEntry = resolvePath("apps/gateway/dist/main.js");
  assertExists(gatewayEntry, buildHint);

  const webPackageJson = resolvePath("apps/web/package.json");
  assertExists(resolvePath("apps/web/.next"), buildHint);
  const webRequire = createRequire(webPackageJson);
  const nextBin = webRequire.resolve("next/dist/bin/next");

  const serviceConfigs = SERVICES.map((service) => {
    const dir = resolvePath(`apps/${service}-service`);
    const entry = resolve(dir, "dist/main.js");
    const runtimeEnvPath = resolve(dir, ".env.runtime.local");
    assertExists(entry, buildHint);
    assertExists(runtimeEnvPath, provisionHint);

    const parsedEnv = parseEnvFile(runtimeEnvPath);
    const dbKey = `${service.toUpperCase()}_DATABASE_URL`;
    const dbUrl = parsedEnv.DATABASE_URL ?? parsedEnv[dbKey];
    if (!dbUrl) {
      throw new Error(`Missing ${dbKey} in ${runtimeEnvPath}. ${provisionHint}`);
    }
    return { service, dir, entry, dbKey, dbUrl };
  });

  const ports = await reserveUniquePorts(SERVICES.length + 2);
  const servicePorts = new Map(SERVICES.map((svc, idx) => [svc, ports[idx]]));
  const gatewayPort = ports[SERVICES.length];
  const webPort = ports[SERVICES.length + 1];

  // Ephemeral in-memory credentials for smoke verification only; never logged.
  const monitorToken = randomBytes(32).toString("hex");
  const authSecret = randomBytes(32).toString("hex");
  const internalServiceToken = randomBytes(32).toString("hex");
  const { privateKey: authPrivateKey } = generateKeyPairSync("ed25519");
  const authSigningKeyPem = authPrivateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const spawned = [];

  try {
    // 1. Start all 11 domain microservices in production mode using runtime DB URLs.
    for (const cfg of serviceConfigs) {
      const port = servicePorts.get(cfg.service);
      const extraEnv =
        cfg.service === "auth"
          ? { JWT_SIGNING_PRIVATE_KEY_PEM: authSigningKeyPem }
          : cfg.service === "invitation"
            ? {
                INTERNAL_SERVICE_TOKEN: internalServiceToken,
                USER_SERVICE_ORIGIN: `http://127.0.0.1:${servicePorts.get("user")}`,
                GUEST_SERVICE_ORIGIN: `http://127.0.0.1:${servicePorts.get("guest")}`,
                EVENT_SERVICE_ORIGIN: `http://127.0.0.1:${servicePorts.get("event")}`,
              }
            : cfg.service === "notification"
              ? {
                  INTERNAL_SERVICE_TOKEN: internalServiceToken,
                  USER_SERVICE_ORIGIN: `http://127.0.0.1:${servicePorts.get("user")}`,
                }
              : {};
      const proc = startProcess(`${cfg.service}-service`, process.execPath, [cfg.entry], cfg.dir, {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(port),
        SERVICE_NAME: `${cfg.service}-service`,
        LOG_LEVEL: "warn",
        [cfg.dbKey]: cfg.dbUrl,
        ...extraEnv,
      });
      spawned.push(proc);
    }

    await Promise.all(
      SERVICES.map(async (service) => {
        const port = servicePorts.get(service);
        const proc = spawned.find((p) => p.name === `${service}-service`);
        await waitForHttpReady(
          proc,
          `http://127.0.0.1:${port}/health/live`,
          ({ response, json }) => response.status === 200 && json?.status === "ok",
        );
        const { response, json } = await fetchJson(`http://127.0.0.1:${port}/health/ready`);
        if (
          response.status !== 200 ||
          json?.status !== "ready" ||
          json?.databaseConfigured !== true
        ) {
          throw new Error(`${service}-service /health/ready failed: status=${response.status}`);
        }
      }),
    );

    const authPort = servicePorts.get("auth");
    const jwksProbe = await fetchJson(`http://127.0.0.1:${authPort}/.well-known/jwks.json`);
    if (
      jwksProbe.response.status !== 200 ||
      !Array.isArray(jwksProbe.json?.keys) ||
      jwksProbe.json.keys.length === 0 ||
      jwksProbe.json.keys[0]?.alg !== "EdDSA" ||
      "d" in (jwksProbe.json.keys[0] ?? {})
    ) {
      throw new Error(`auth-service JWKS probe failed: status=${jwksProbe.response.status}`);
    }

    // 2. Start API gateway wired to the local auth-service smoke instance.
    const gatewayProc = startProcess(
      "gateway",
      process.execPath,
      [gatewayEntry],
      resolvePath("apps/gateway"),
      {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(gatewayPort),
        SERVICE_NAME: "gateway",
        LOG_LEVEL: "warn",
        AUTH_SERVICE_ORIGIN: `http://127.0.0.1:${authPort}`,
        GATEWAY_MONITOR_TOKEN: monitorToken,
      },
    );
    spawned.push(gatewayProc);

    await waitForHttpReady(
      gatewayProc,
      `http://127.0.0.1:${gatewayPort}/health/live`,
      ({ response, json }) => response.status === 200 && json?.status === "ok",
    );

    const gwReady = await fetchJson(`http://127.0.0.1:${gatewayPort}/health/ready`);
    if (gwReady.response.status !== 200 || gwReady.json?.status !== "ready") {
      throw new Error(`gateway /health/ready failed: status=${gwReady.response.status}`);
    }

    const unauthAuthReady = await fetchJson(
      `http://127.0.0.1:${gatewayPort}/api/v1/health/auth/ready`,
    );
    if (unauthAuthReady.response.status !== 404) {
      throw new Error(
        `Expected 404 for unauthenticated /api/v1/health/auth/ready, got ${unauthAuthReady.response.status}`,
      );
    }

    const unauthMetrics = await fetchJson(`http://127.0.0.1:${gatewayPort}/metrics`);
    if (unauthMetrics.response.status !== 404) {
      throw new Error(
        `Expected 404 for unauthenticated /metrics, got ${unauthMetrics.response.status}`,
      );
    }

    const correlationId = randomUUID();
    const authReady = await fetchJson(`http://127.0.0.1:${gatewayPort}/api/v1/health/auth/ready`, {
      headers: {
        authorization: `Bearer ${monitorToken}`,
        "x-correlation-id": correlationId,
      },
    });
    if (
      authReady.response.status !== 200 ||
      authReady.response.headers.get("x-correlation-id") !== correlationId ||
      authReady.json?.data?.service !== "auth-service" ||
      authReady.json?.data?.status !== "ready"
    ) {
      throw new Error(
        `gateway /api/v1/health/auth/ready probe failed (${authReady.response.status})`,
      );
    }

    const metrics = await fetchJson(`http://127.0.0.1:${gatewayPort}/metrics`, {
      headers: { authorization: `Bearer ${monitorToken}` },
    });
    if (metrics.response.status !== 200 || !metrics.text.includes("wgms_gateway_requests_total")) {
      throw new Error(`gateway /metrics probe failed (${metrics.response.status})`);
    }

    // 3. Start Next.js web BFF in production mode wired to the local gateway.
    const webProc = startProcess(
      "web",
      process.execPath,
      [nextBin, "start", "-H", "127.0.0.1", "-p", String(webPort)],
      resolvePath("apps/web"),
      {
        NODE_ENV: "production",
        AUTH_SECRET: authSecret,
        AUTH_URL: `http://127.0.0.1:${webPort}`,
        API_GATEWAY_URL: `http://127.0.0.1:${gatewayPort}`,
      },
    );
    spawned.push(webProc);

    await waitForHttpReady(
      webProc,
      `http://127.0.0.1:${webPort}/api/health/live`,
      ({ response, json }) => response.status === 200 && json?.status === "ok",
    );

    const webReady = await fetchJson(`http://127.0.0.1:${webPort}/api/health/ready`);
    if (
      webReady.response.status !== 200 ||
      webReady.json?.status !== "ready" ||
      webReady.json?.service !== "web"
    ) {
      throw new Error(`web /api/health/ready failed: status=${webReady.response.status}`);
    }

    const webRoot = await fetchJson(`http://127.0.0.1:${webPort}/`, { redirect: "manual" });
    if (
      webRoot.response.status !== 307 ||
      !webRoot.response.headers.get("location")?.includes("/login")
    ) {
      throw new Error(`web GET / failed: status=${webRoot.response.status}`);
    }

    const webLogin = await fetchJson(`http://127.0.0.1:${webPort}/login`);
    if (webLogin.response.status !== 200) {
      throw new Error(`web GET /login failed: status=${webLogin.response.status}`);
    }

    console.log(
      `Local smoke test passed: ${SERVICES.length} domain services (databaseConfigured=true), gateway (fail-closed auth/metrics + correlation-id + auth/ready), and web BFF (/ -> /login, /api/health/live, /api/health/ready).`,
    );
  } finally {
    await Promise.all(spawned.map((proc) => stopProcess(proc)));
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
