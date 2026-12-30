import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { performance } from "node:perf_hooks";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const authRequire = createRequire(resolve(process.cwd(), "apps/auth-service/package.json"));
const userRequire = createRequire(resolve(process.cwd(), "apps/user-service/package.json"));
const collectionRequire = createRequire(
  resolve(process.cwd(), "apps/collection-service/package.json"),
);
const giftRequire = createRequire(resolve(process.cwd(), "apps/gift-service/package.json"));
const { PrismaClient: AuthPrisma } = authRequire("./generated/prisma/index.js");
const { PrismaClient: UserPrisma } = userRequire("./generated/prisma/index.js");
const { PrismaClient: CollectionPrisma } = collectionRequire("./generated/prisma/index.js");
const { PrismaClient: GiftPrisma } = giftRequire("./generated/prisma/index.js");
const argon2 = authRequire("argon2");

const SERVICES = ["auth", "user", "event", "guest", "collection", "gift"];
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();

function reservePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.unref();
    s.on("error", rej);
    s.listen(0, "127.0.0.1", () => {
      const addr = s.address();
      if (!addr || typeof addr === "string") return s.close(() => rej(new Error("port error")));
      const { port } = addr;
      s.close((e) => (e ? rej(e) : res(port)));
    });
  });
}

async function bootPostgresContainer(password) {
  const container = docker(
    "run",
    "--rm",
    "-d",
    "--pull=never",
    "-p",
    "127.0.0.1::5432",
    "-e",
    "POSTGRES_PASSWORD=" + password,
    "public.ecr.aws/docker/library/postgres:16-alpine",
  );
  const port = docker("port", container, "5432/tcp").match(/^127\.0\.0\.1:(\d+)$/)?.[1];
  assert.ok(port);
  for (let i = 0; i < 80; i++) {
    try {
      if (
        docker("exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "postgres").includes(
          "accepting connections",
        )
      ) {
        return { container, port };
      }
    } catch {
      // starting
    }
    await delay(250);
  }
  throw new Error("Postgres container failed to become ready");
}

function createRolesAndDbs(container, password, port, runMigrations) {
  const urls = {};
  for (const service of SERVICES) {
    const db = `wgms_${service}_db`;
    const owner = `${service}_migrator`;
    const runtime = `${service}_app`;
    const url = (role) => `postgresql://${role}:${password}@127.0.0.1:${port}/${db}`;
    docker(
      "exec",
      container,
      "psql",
      "-U",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      `CREATE ROLE ${owner} LOGIN PASSWORD '${password}'; CREATE ROLE ${runtime} LOGIN PASSWORD '${password}'`,
      "-c",
      `CREATE DATABASE ${db} OWNER ${owner}`,
    );
    if (runMigrations) {
      execFileSync(
        process.execPath,
        ["./node_modules/prisma/build/index.js", "migrate", "deploy"],
        {
          cwd: `apps/${service}-service`,
          env: { ...process.env, [`${service.toUpperCase()}_DATABASE_URL`]: url(owner) },
          stdio: "pipe",
        },
      );
    }
    urls[service] = url(runtime);
  }
  return urls;
}

function startService(name, dir, env) {
  const tail = [];
  const child = spawn(process.execPath, [resolve(process.cwd(), dir, "dist/main.js")], {
    cwd: resolve(process.cwd(), dir),
    env: { ...process.env, NODE_ENV: "production", HOST: "127.0.0.1", LOG_LEVEL: "error", ...env },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const onData = (c) => {
    for (const l of String(c).split(/\r?\n/)) {
      if (l.trim()) {
        tail.push(l);
        if (tail.length > 20) tail.shift();
      }
    }
  };
  child.stdout?.on("data", onData);
  child.stderr?.on("data", onData);
  return { name, child, tail };
}

async function waitReady(proc, url) {
  const end = Date.now() + 30_000;
  while (Date.now() < end) {
    if (proc.child.exitCode !== null) {
      throw new Error(`${proc.name} exited (${proc.child.exitCode}):\n${proc.tail.join("\n")}`);
    }
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      if (r.status === 200) return;
    } catch {
      // retry
    }
    await delay(200);
  }
  throw new Error(`Timeout waiting for ${proc.name}:\n${proc.tail.join("\n")}`);
}

async function stopService(proc) {
  if (!proc || proc.child.exitCode !== null) return;
  await new Promise((done) => {
    const t = setTimeout(() => {
      try {
        proc.child.kill("SIGKILL");
      } catch {
        // ignore
      }
      done();
    }, 3_000);
    proc.child.once("exit", () => {
      clearTimeout(t);
      done();
    });
    try {
      proc.child.kill("SIGTERM");
    } catch {
      clearTimeout(t);
      done();
    }
  });
}

async function bootAppStack(urls, signingKeyPem, internalToken) {
  const [uP, aP, eP, gP, cP, gfP, gwP] = await Promise.all(
    Array.from({ length: 7 }, () => reservePort()),
  );
  const origin = (p) => `http://127.0.0.1:${p}`;
  const procs = [];
  const defs = [
    [
      "user-service",
      "apps/user-service",
      uP,
      {
        SERVICE_NAME: "user-service",
        USER_DATABASE_URL: urls.user,
        EVENT_SERVICE_ORIGIN: origin(eP),
        INTERNAL_SERVICE_TOKEN: internalToken,
      },
    ],
    [
      "auth-service",
      "apps/auth-service",
      aP,
      {
        SERVICE_NAME: "auth-service",
        AUTH_DATABASE_URL: urls.auth,
        USER_SERVICE_ORIGIN: origin(uP),
        INTERNAL_SERVICE_TOKEN: internalToken,
        JWT_ISSUER: origin(aP),
        JWT_AUDIENCE: "wgms-api",
        JWT_SIGNING_PRIVATE_KEY_PEM: signingKeyPem,
      },
    ],
    [
      "event-service",
      "apps/event-service",
      eP,
      {
        SERVICE_NAME: "event-service",
        EVENT_DATABASE_URL: urls.event,
        USER_SERVICE_ORIGIN: origin(uP),
        INTERNAL_SERVICE_TOKEN: internalToken,
      },
    ],
    [
      "guest-service",
      "apps/guest-service",
      gP,
      {
        SERVICE_NAME: "guest-service",
        GUEST_DATABASE_URL: urls.guest,
        USER_SERVICE_ORIGIN: origin(uP),
        EVENT_SERVICE_ORIGIN: origin(eP),
        INTERNAL_SERVICE_TOKEN: internalToken,
      },
    ],
    [
      "collection-service",
      "apps/collection-service",
      cP,
      {
        SERVICE_NAME: "collection-service",
        COLLECTION_DATABASE_URL: urls.collection,
        USER_SERVICE_ORIGIN: origin(uP),
        EVENT_SERVICE_ORIGIN: origin(eP),
        GIFT_SERVICE_ORIGIN: origin(gfP),
        INTERNAL_SERVICE_TOKEN: internalToken,
      },
    ],
    [
      "gift-service",
      "apps/gift-service",
      gfP,
      {
        SERVICE_NAME: "gift-service",
        GIFT_DATABASE_URL: urls.gift,
        USER_SERVICE_ORIGIN: origin(uP),
        EVENT_SERVICE_ORIGIN: origin(eP),
        GUEST_SERVICE_ORIGIN: origin(gP),
        COLLECTION_SERVICE_ORIGIN: origin(cP),
        INTERNAL_SERVICE_TOKEN: internalToken,
      },
    ],
    [
      "gateway",
      "apps/gateway",
      gwP,
      {
        SERVICE_NAME: "gateway",
        AUTH_SERVICE_ORIGIN: origin(aP),
        USER_SERVICE_ORIGIN: origin(uP),
        EVENT_SERVICE_ORIGIN: origin(eP),
        GUEST_SERVICE_ORIGIN: origin(gP),
        COLLECTION_SERVICE_ORIGIN: origin(cP),
        GIFT_SERVICE_ORIGIN: origin(gfP),
        JWKS_URL: `${origin(aP)}/.well-known/jwks.json`,
        JWT_ISSUER: origin(aP),
        JWT_AUDIENCE: "wgms-api",
        INTERNAL_SERVICE_TOKEN: internalToken,
      },
    ],
  ];
  for (const [name, dir, port, env] of defs) {
    const p = startService(name, dir, { PORT: String(port), ...env });
    procs.push(p);
    await waitReady(p, `${origin(port)}/health/ready`);
  }
  const gw = origin(gwP);
  async function api(token, method, path, body, extra = {}) {
    const headers = { accept: "application/json", ...extra };
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    const r = await fetch(`${gw}/api/v1${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, json: await r.json().catch(() => null) };
  }
  return { procs, api };
}

async function main() {
  const backupDir = mkdtempSync(join(tmpdir(), "wgms-s12-backup-"));
  const password = randomUUID();
  const { privateKey } = generateKeyPairSync("ed25519");
  const signingKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const internalToken = randomBytes(32).toString("hex");

  let primary = null;
  let restored = null;
  let stackA = null;
  let stackB = null;

  try {
    // 1. Provision primary cluster & commit representative financial state
    primary = await bootPostgresContainer(password);
    const urlsA = createRolesAndDbs(primary.container, password, primary.port, true);

    const authDbA = new AuthPrisma({ datasources: { db: { url: urlsA.auth } } });
    const userDbA = new UserPrisma({ datasources: { db: { url: urlsA.user } } });
    const collDbA = new CollectionPrisma({ datasources: { db: { url: urlsA.collection } } });

    const ownerId = randomUUID();
    const collectorId = randomUUID();
    const ownerEmail = `s12-restore-owner-${ownerId.slice(0, 8)}@example.test`;
    const collectorEmail = `s12-restore-collector-${collectorId.slice(0, 8)}@example.test`;
    const userPass = "RestoreDrill#Synthetic2026!";
    const hash = await argon2.hash(userPass, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
    const adminRole = await userDbA.role.findFirst({
      where: { scope: "PLATFORM", name: "PLATFORM_ADMIN" },
    });
    const collectorRole = await userDbA.role.findFirst({
      where: { scope: "EVENT", name: "COLLECTOR" },
    });
    assert.ok(adminRole && collectorRole);
    await userDbA.user.createMany({
      data: [
        {
          id: ownerId,
          emailNormalized: ownerEmail,
          displayName: "Restore Owner",
          status: "ACTIVE",
        },
        {
          id: collectorId,
          emailNormalized: collectorEmail,
          displayName: "Restore Collector",
          status: "ACTIVE",
        },
      ],
    });
    await userDbA.platformRole.create({
      data: { id: randomUUID(), userId: ownerId, roleId: adminRole.id },
    });
    await authDbA.credential.createMany({
      data: [
        {
          id: randomUUID(),
          userId: ownerId,
          passwordHash: hash,
          verifiedAt: new Date(),
          version: 1,
        },
        {
          id: randomUUID(),
          userId: collectorId,
          passwordHash: hash,
          verifiedAt: new Date(),
          version: 1,
        },
      ],
    });

    stackA = await bootAppStack(urlsA, signingKeyPem, internalToken);
    let ownerAuth = (
      await stackA.api(null, "POST", "/auth/login", { email: ownerEmail, password: userPass })
    ).json.data;
    let collAuth = (
      await stackA.api(null, "POST", "/auth/login", { email: collectorEmail, password: userPass })
    ).json.data;
    const refresh = async (api, auth) =>
      (await api(null, "POST", "/auth/refresh", { refreshToken: auth.refreshToken })).json.data;

    const evId = (
      await stackA.api(
        ownerAuth.accessToken,
        "POST",
        "/events",
        {
          title: "S12 Backup Restore Wedding",
          coupleNames: ["Bopha", "Vanna"],
          startsAt: "2032-02-14T09:00:00+07:00",
          timezone: "Asia/Phnom_Penh",
        },
        { "idempotency-key": randomUUID() },
      )
    ).json.data.eventId;
    ownerAuth = await refresh(stackA.api, ownerAuth);
    for (const [i, toStatus] of ["UPCOMING", "ACTIVE"].entries()) {
      assert.equal(
        (
          await stackA.api(ownerAuth.accessToken, "POST", `/events/${evId}/transitions`, {
            expectedVersion: i + 1,
            toStatus,
          })
        ).status,
        200,
      );
    }
    assert.equal(
      (
        await stackA.api(ownerAuth.accessToken, "POST", `/events/${evId}/assignments`, {
          userId: collectorId,
          roleId: collectorRole.id,
        })
      ).status,
      201,
    );
    collAuth = await refresh(stackA.api, collAuth);

    const guestId = (
      await stackA.api(ownerAuth.accessToken, "POST", `/events/${evId}/guests`, {
        name: "Restore Synthetic Guest",
        expectedAttendanceStatus: "ACCEPTED",
      })
    ).json.data.id;
    const session = await collDbA.collectionSession.create({
      data: { eventId: evId, name: "Desk A", status: "OPEN", openedAt: new Date() },
    });
    await collDbA.collectorAssignment.create({
      data: { sessionId: session.id, eventId: evId, userId: collectorId, status: "ACTIVE" },
    });

    const khrKey = randomUUID();
    const khrPayload = {
      guestId,
      sessionId: session.id,
      type: "CASH",
      currency: "KHR",
      amount: "120000",
      collectedAt: new Date().toISOString(),
    };
    const gKhr = (
      await stackA.api(collAuth.accessToken, "POST", `/events/${evId}/gifts`, khrPayload, {
        "idempotency-key": khrKey,
      })
    ).json.data;
    const gUsd = (
      await stackA.api(
        collAuth.accessToken,
        "POST",
        `/events/${evId}/gifts`,
        {
          guestId,
          sessionId: session.id,
          type: "CASH",
          currency: "USD",
          amount: "50.25",
          collectedAt: new Date().toISOString(),
        },
        { "idempotency-key": randomUUID() },
      )
    ).json.data;
    const gPending = (
      await stackA.api(
        collAuth.accessToken,
        "POST",
        `/events/${evId}/gifts`,
        {
          guestId,
          sessionId: session.id,
          type: "CASH",
          currency: "USD",
          amount: "15.00",
          collectedAt: new Date().toISOString(),
        },
        { "idempotency-key": randomUUID() },
      )
    ).json.data;
    const gPhysical = (
      await stackA.api(
        collAuth.accessToken,
        "POST",
        `/events/${evId}/gifts`,
        {
          guestId,
          sessionId: session.id,
          type: "PHYSICAL",
          description: "Gold Necklace",
          estimateAmount: "200.00",
          estimateCurrency: "USD",
          collectedAt: new Date().toISOString(),
        },
        { "idempotency-key": randomUUID() },
      )
    ).json.data;

    for (const id of [gKhr.id, gUsd.id, gPhysical.id]) {
      const dec = await stackA.api(
        ownerAuth.accessToken,
        "POST",
        `/events/${evId}/gifts/${id}/decisions`,
        { expectedVersion: 1, decision: "VERIFY", reason: null },
        { "idempotency-key": randomUUID() },
      );
      assert.equal(dec.status, 200);
    }

    await Promise.all([authDbA.$disconnect(), userDbA.$disconnect(), collDbA.$disconnect()]);

    // 2. Take real pg_dump backups of all 6 service databases
    for (const service of SERVICES) {
      const db = `wgms_${service}_db`;
      const dump = execFileSync(
        "docker",
        ["exec", primary.container, "pg_dump", "-U", "postgres", "--clean", "--if-exists", db],
        { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
      );
      writeFileSync(join(backupDir, `${db}.sql`), dump, "utf8");
    }

    // 3. Simulate total primary cluster outage (stop app stack + destroy primary container)
    await Promise.all(stackA.procs.map((p) => stopService(p)));
    stackA = null;
    docker("stop", "-t", "2", primary.container);
    primary = null;

    // 4. Measure RTO: boot fresh PostgreSQL 16 cluster, restore all 6 dumps, restart services
    const rtoStart = performance.now();
    restored = await bootPostgresContainer(password);
    const urlsB = createRolesAndDbs(restored.container, password, restored.port, false);
    for (const service of SERVICES) {
      const db = `wgms_${service}_db`;
      const sql = readFileSync(join(backupDir, `${db}.sql`), "utf8");
      execFileSync(
        "docker",
        ["exec", "-i", restored.container, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", db],
        { input: sql, stdio: ["pipe", "pipe", "pipe"] },
      );
    }
    stackB = await bootAppStack(urlsB, signingKeyPem, internalToken);
    const rtoSeconds = Math.round(((performance.now() - rtoStart) / 1000) * 100) / 100;

    // 5. Reconcile restored cluster through live Gateway + Gift DB
    const ownerTokB = (
      await stackB.api(null, "POST", "/auth/login", { email: ownerEmail, password: userPass })
    ).json.data.accessToken;
    const collTokB = (
      await stackB.api(null, "POST", "/auth/login", { email: collectorEmail, password: userPass })
    ).json.data.accessToken;

    const listRes = await stackB.api(ownerTokB, "GET", `/events/${evId}/gifts?limit=25`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.json.data.length, 4, "Expected all 4 gifts restored");

    // Verify idempotency survival across restore (replaying original khrKey returns exact original gift ID)
    const replay = await stackB.api(collTokB, "POST", `/events/${evId}/gifts`, khrPayload, {
      "idempotency-key": khrKey,
    });
    assert.ok(replay.status === 200 || replay.status === 201);
    assert.equal(
      replay.json.data.id,
      gKhr.id,
      "Restored idempotency record must return original gift ID",
    );

    // Verify exact verified cash totals in restored Gift DB (120,000 KHR + 50.25 USD; pending & physical excluded)
    const giftDbB = new GiftPrisma({ datasources: { db: { url: urlsB.gift } } });
    try {
      const rows = await giftDbB.gift.findMany({
        where: { eventId: evId },
        include: { effectiveRevision: true },
      });
      assert.equal(rows.length, 4);
      const verifiedCash = rows.filter(
        (r) => r.status === "VERIFIED" && r.type === "CASH" && r.effectiveRevision,
      );
      assert.equal(verifiedCash.length, 2);
      const khrTotal = verifiedCash
        .filter((r) => r.effectiveRevision.currency === "KHR")
        .reduce((a, r) => a + BigInt(r.effectiveRevision.amount.toFixed(0)), 0n);
      const usdCents = verifiedCash
        .filter((r) => r.effectiveRevision.currency === "USD")
        .reduce(
          (a, r) => a + BigInt(Math.round(Number(r.effectiveRevision.amount.toFixed(2)) * 100)),
          0n,
        );
      assert.equal(khrTotal, 120000n, "Exact restored verified KHR total must equal 120,000");
      assert.equal(usdCents, 5025n, "Exact restored verified USD total must equal 50.25");
      assert.equal(
        rows.find((r) => r.id === gPending.id)?.effectiveRevisionId,
        null,
        "Pending gift must remain excluded after restore",
      );
      assert.equal(
        rows.find((r) => r.id === gPhysical.id)?.effectiveRevision?.estimateAmount?.toFixed(2),
        "200.00",
        "Physical gift estimate preserved separately from cash totals",
      );
    } finally {
      await giftDbB.$disconnect();
    }

    console.log(
      `PASS WG-S12-04 (AT-17) local pg_dump/restore drill: 6 DBs restored to fresh PostgreSQL 16 cluster in RTO=${rtoSeconds}s (target <=14400s); verified 120000 KHR + 50.25 USD exact, pending/physical excluded, idempotency preserved`,
    );
  } finally {
    if (stackA) await Promise.all(stackA.procs.map((p) => stopService(p)));
    if (stackB) await Promise.all(stackB.procs.map((p) => stopService(p)));
    if (primary) {
      try {
        docker("stop", "-t", "2", primary.container);
      } catch {
        // ignore
      }
    }
    if (restored) {
      try {
        docker("stop", "-t", "2", restored.container);
      } catch {
        // ignore
      }
    }
    rmSync(backupDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
