import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import { withPostgres } from "../postgres/disposable-postgres.mjs";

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
    await new Promise((r) => setTimeout(r, 200));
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

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[idx] * 100) / 100;
}

await withPostgres(["auth", "user", "event", "guest", "collection", "gift"], async (urls) => {
  const authDb = new AuthPrisma({ datasources: { db: { url: urls.auth } } });
  const userDb = new UserPrisma({ datasources: { db: { url: urls.user } } });
  const collectionDb = new CollectionPrisma({ datasources: { db: { url: urls.collection } } });
  const giftDb = new GiftPrisma({ datasources: { db: { url: urls.gift } } });
  const procs = [];

  try {
    const ownerId = randomUUID();
    const collectorId = randomUUID();
    const ownerEmail = `s12-load-owner-${ownerId.slice(0, 8)}@example.test`;
    const collectorEmail = `s12-load-collector-${collectorId.slice(0, 8)}@example.test`;
    const password = "LoadRehearsal#Synthetic2026!";
    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });

    const ownerPlatformRole = await userDb.role.findFirst({
      where: { scope: "PLATFORM", name: "PLATFORM_ADMIN" },
    });
    const collectorRole = await userDb.role.findFirst({
      where: { scope: "EVENT", name: "COLLECTOR" },
    });
    assert.ok(ownerPlatformRole && collectorRole);

    await userDb.user.createMany({
      data: [
        { id: ownerId, emailNormalized: ownerEmail, displayName: "Load Owner", status: "ACTIVE" },
        {
          id: collectorId,
          emailNormalized: collectorEmail,
          displayName: "Load Collector",
          status: "ACTIVE",
        },
      ],
    });
    await userDb.platformRole.create({
      data: { id: randomUUID(), userId: ownerId, roleId: ownerPlatformRole.id },
    });
    await authDb.credential.createMany({
      data: [
        { id: randomUUID(), userId: ownerId, passwordHash, verifiedAt: new Date(), version: 1 },
        { id: randomUUID(), userId: collectorId, passwordHash, verifiedAt: new Date(), version: 1 },
      ],
    });

    const { privateKey } = generateKeyPairSync("ed25519");
    const signingKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const internalToken = randomBytes(32).toString("hex");
    const [uP, aP, eP, gP, cP, gfP, gwP] = await Promise.all(
      Array.from({ length: 7 }, () => reservePort()),
    );
    const origin = (p) => `http://127.0.0.1:${p}`;

    const services = [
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

    for (const [name, dir, port, env] of services) {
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

    let ownerAuth = (await api(null, "POST", "/auth/login", { email: ownerEmail, password })).json
      .data;
    let collectorAuth = (
      await api(null, "POST", "/auth/login", { email: collectorEmail, password })
    ).json.data;
    async function refreshToken(authData) {
      const res = await api(null, "POST", "/auth/refresh", { refreshToken: authData.refreshToken });
      assert.equal(res.status, 200);
      return res.json.data;
    }

    const evRes = await api(
      ownerAuth.accessToken,
      "POST",
      "/events",
      {
        title: "S12 Load Rehearsal Wedding",
        coupleNames: ["Sophea", "Dara"],
        startsAt: "2032-01-15T09:00:00+07:00",
        timezone: "Asia/Phnom_Penh",
      },
      { "idempotency-key": randomUUID() },
    );
    assert.equal(evRes.status, 201);
    const ev = { id: evRes.json.data.eventId };
    assert.ok(ev.id);
    ownerAuth = await refreshToken(ownerAuth);
    const ownerTok = ownerAuth.accessToken;

    for (const [idx, toStatus] of ["UPCOMING", "ACTIVE"].entries()) {
      const t = await api(ownerTok, "POST", `/events/${ev.id}/transitions`, {
        expectedVersion: idx + 1,
        toStatus,
      });
      assert.equal(t.status, 200);
    }
    const assign = await api(ownerTok, "POST", `/events/${ev.id}/assignments`, {
      userId: collectorId,
      roleId: collectorRole.id,
    });
    assert.equal(assign.status, 201);
    collectorAuth = await refreshToken(collectorAuth);
    const collectorTok = collectorAuth.accessToken;

    const guest = (
      await api(ownerTok, "POST", `/events/${ev.id}/guests`, {
        name: "Synthetic Guest Load",
        expectedAttendanceStatus: "ACCEPTED",
      })
    ).json.data;
    assert.ok(guest?.id);

    const session = await collectionDb.collectionSession.create({
      data: { eventId: ev.id, name: "Main Desk", status: "OPEN", openedAt: new Date() },
    });
    await collectionDb.collectorAssignment.create({
      data: { sessionId: session.id, eventId: ev.id, userId: collectorId, status: "ACTIVE" },
    });

    // Warm up caches/JIT
    assert.equal((await api(ownerTok, "GET", `/events/${ev.id}/guests?limit=25`)).status, 200);

    // 20 concurrent workers: 12 ordinary readers (5 reads each = 60 reads) + 8 collectors (5 gifts each = 40 gifts: 20 KHR x 40,000 + 20 USD x 25.00)
    const readLatencies = [];
    const writeLatencies = [];

    const readers = Array.from({ length: 12 }, async () => {
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        const r = await api(ownerTok, "GET", `/events/${ev.id}/guests?limit=25`);
        readLatencies.push(performance.now() - t0);
        assert.equal(r.status, 200);
      }
    });

    const writers = Array.from({ length: 8 }, async (_, w) => {
      for (let i = 0; i < 5; i++) {
        const isKhr = (w * 5 + i) % 2 === 0;
        const key = randomUUID();
        const t0 = performance.now();
        const r = await api(
          collectorTok,
          "POST",
          `/events/${ev.id}/gifts`,
          isKhr
            ? {
                guestId: guest.id,
                sessionId: session.id,
                type: "CASH",
                currency: "KHR",
                amount: "40000",
                collectedAt: new Date().toISOString(),
              }
            : {
                guestId: guest.id,
                sessionId: session.id,
                type: "CASH",
                currency: "USD",
                amount: "25.00",
                collectedAt: new Date().toISOString(),
              },
          { "idempotency-key": key },
        );
        writeLatencies.push(performance.now() - t0);
        assert.equal(r.status, 201, `Unexpected gift submit status ${r.status}`);
      }
    });

    await Promise.all([...readers, ...writers]);

    // Verify exact committed totals in Gift DB (20 * 40,000 KHR = 800,000 KHR; 20 * 25.00 USD = 500.00 USD; 40 total gifts, all PENDING)
    const gifts = await giftDb.gift.findMany({
      where: { eventId: ev.id },
      include: { revisions: true },
    });
    assert.equal(gifts.length, 40, "Expected 40 committed gifts under 20-worker burst");
    assert.ok(
      gifts.every(
        (g) => g.status === "PENDING" && g.effectiveRevisionId === null && g.revisions.length === 1,
      ),
      "BR-06: pending gifts must remain unverified with null effectiveRevisionId and 1 initial revision",
    );
    const khrSum = gifts
      .filter((g) => g.revisions[0].currency === "KHR")
      .reduce((acc, g) => acc + BigInt(g.revisions[0].amount.toFixed(0)), 0n);
    const usdCents = gifts
      .filter((g) => g.revisions[0].currency === "USD")
      .reduce(
        (acc, g) => acc + BigInt(Math.round(Number(g.revisions[0].amount.toFixed(2)) * 100)),
        0n,
      );
    assert.equal(khrSum, 800000n, "Expected exact 800,000 KHR");
    assert.equal(usdCents, 50000n, "Expected exact 500.00 USD");

    const readP50 = percentile(readLatencies, 50);
    const readP95 = percentile(readLatencies, 95);
    const writeP50 = percentile(writeLatencies, 50);
    const writeP95 = percentile(writeLatencies, 95);
    console.log(
      `PASS WG-S12-03 local 20-staff burst: reads(n=60) p50=${readP50}ms p95=${readP95}ms (<500ms target); gifts(n=40) p50=${writeP50}ms p95=${writeP95}ms (<1000ms target); reconciled 800000 KHR + 500.00 USD`,
    );
    assert.ok(readP95 < 500, `Local read p95 ${readP95}ms exceeded 500ms target`);
    assert.ok(writeP95 < 1000, `Local gift write p95 ${writeP95}ms exceeded 1000ms target`);
  } finally {
    await Promise.all(procs.map((p) => stopService(p)));
    await Promise.all([
      authDb.$disconnect(),
      userDb.$disconnect(),
      collectionDb.$disconnect(),
      giftDb.$disconnect(),
    ]);
  }
});
