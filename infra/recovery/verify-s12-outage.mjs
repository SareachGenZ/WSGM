import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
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

function deterministicPaperKey(eventId, receiptNumber) {
  const hex = createHash("sha256").update(`${eventId}:${receiptNumber}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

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
    await delay(200);
  }
  throw new Error(`Timeout waiting for ${proc.name}`);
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

await withPostgres(["auth", "user", "event", "guest", "collection", "gift"], async (urls) => {
  const authDb = new AuthPrisma({ datasources: { db: { url: urls.auth } } });
  const userDb = new UserPrisma({ datasources: { db: { url: urls.user } } });
  const collDb = new CollectionPrisma({ datasources: { db: { url: urls.collection } } });
  const giftDb = new GiftPrisma({ datasources: { db: { url: urls.gift } } });
  const procs = [];

  try {
    const ownerId = randomUUID();
    const collectorId = randomUUID();
    const ownerEmail = `s12-outage-owner-${ownerId.slice(0, 8)}@example.test`;
    const collectorEmail = `s12-outage-collector-${collectorId.slice(0, 8)}@example.test`;
    const userPass = "OutageDrill#Synthetic2026!";
    const hash = await argon2.hash(userPass, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
    const adminRole = await userDb.role.findFirst({
      where: { scope: "PLATFORM", name: "PLATFORM_ADMIN" },
    });
    const collectorRole = await userDb.role.findFirst({
      where: { scope: "EVENT", name: "COLLECTOR" },
    });
    assert.ok(adminRole && collectorRole);
    await userDb.user.createMany({
      data: [
        { id: ownerId, emailNormalized: ownerEmail, displayName: "Outage Owner", status: "ACTIVE" },
        {
          id: collectorId,
          emailNormalized: collectorEmail,
          displayName: "Outage Collector",
          status: "ACTIVE",
        },
      ],
    });
    await userDb.platformRole.create({
      data: { id: randomUUID(), userId: ownerId, roleId: adminRole.id },
    });
    await authDb.credential.createMany({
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

    const { privateKey } = generateKeyPairSync("ed25519");
    const signingKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const internalToken = randomBytes(32).toString("hex");
    const [uP, aP, eP, gP, cP, gfP, gwP] = await Promise.all(
      Array.from({ length: 7 }, () => reservePort()),
    );
    const origin = (p) => `http://127.0.0.1:${p}`;

    const backendDefs = [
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
    ];
    for (const [name, dir, port, env] of backendDefs) {
      const p = startService(name, dir, { PORT: String(port), ...env });
      procs.push(p);
      await waitReady(p, `${origin(port)}/health/ready`);
    }

    const gatewayEnv = {
      PORT: String(gwP),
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
    };
    let gwProc = startService("gateway", "apps/gateway", gatewayEnv);
    procs.push(gwProc);
    await waitReady(gwProc, `${origin(gwP)}/health/ready`);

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

    let ownerAuth = (
      await api(null, "POST", "/auth/login", { email: ownerEmail, password: userPass })
    ).json.data;
    let collAuth = (
      await api(null, "POST", "/auth/login", { email: collectorEmail, password: userPass })
    ).json.data;
    const refresh = async (auth) =>
      (await api(null, "POST", "/auth/refresh", { refreshToken: auth.refreshToken })).json.data;

    const evId = (
      await api(
        ownerAuth.accessToken,
        "POST",
        "/events",
        {
          title: "S12 Venue Outage Contingency Wedding",
          coupleNames: ["Kosal", "Maly"],
          startsAt: "2032-03-01T09:00:00+07:00",
          timezone: "Asia/Phnom_Penh",
        },
        { "idempotency-key": randomUUID() },
      )
    ).json.data.eventId;
    ownerAuth = await refresh(ownerAuth);
    for (const [i, toStatus] of ["UPCOMING", "ACTIVE"].entries()) {
      assert.equal(
        (
          await api(ownerAuth.accessToken, "POST", `/events/${evId}/transitions`, {
            expectedVersion: i + 1,
            toStatus,
          })
        ).status,
        200,
      );
    }
    assert.equal(
      (
        await api(ownerAuth.accessToken, "POST", `/events/${evId}/assignments`, {
          userId: collectorId,
          roleId: collectorRole.id,
        })
      ).status,
      201,
    );
    collAuth = await refresh(collAuth);

    const guestId = (
      await api(ownerAuth.accessToken, "POST", `/events/${evId}/guests`, {
        name: "Manual Contingency Guest",
        expectedAttendanceStatus: "ACCEPTED",
      })
    ).json.data.id;
    const session = await collDb.collectionSession.create({
      data: { eventId: evId, name: "Fallback Desk", status: "OPEN", openedAt: new Date() },
    });
    await collDb.collectorAssignment.create({
      data: { sessionId: session.id, eventId: evId, userId: collectorId, status: "ACTIVE" },
    });

    // 1. Simulate venue connectivity outage (Gateway stopped; verify fail-closed with zero offline sync)
    await stopService(gwProc);
    let outageObserved = false;
    try {
      await fetch(`${gw}/api/v1/events/${evId}/gifts`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${collAuth.accessToken}`,
          "content-type": "application/json",
          "idempotency-key": deterministicPaperKey(evId, "PAPER-2026-0001"),
        },
        body: JSON.stringify({
          guestId,
          sessionId: session.id,
          type: "CASH",
          currency: "KHR",
          amount: "80000",
        }),
      });
    } catch {
      outageObserved = true;
    }
    assert.equal(outageObserved, true, "Expected network failure during simulated venue outage");

    // 2. Manual contingency ledger captured on uniquely numbered paper receipts during outage
    const collectedAt = new Date().toISOString();
    const paperLedger = [
      {
        receiptNo: "PAPER-2026-0001",
        payload: {
          guestId,
          sessionId: session.id,
          type: "CASH",
          currency: "KHR",
          amount: "80000",
          notes: "Manual paper receipt PAPER-2026-0001",
          collectedAt,
        },
      },
      {
        receiptNo: "PAPER-2026-0002",
        payload: {
          guestId,
          sessionId: session.id,
          type: "CASH",
          currency: "USD",
          amount: "35.50",
          notes: "Manual paper receipt PAPER-2026-0002",
          collectedAt,
        },
      },
      {
        receiptNo: "PAPER-2026-0003",
        payload: {
          guestId,
          sessionId: session.id,
          type: "PHYSICAL",
          description: "Silk Scarf",
          notes: "Manual paper receipt PAPER-2026-0003",
          collectedAt,
        },
      },
    ];

    // 3. Restore connectivity (restart Gateway) and perform controlled re-entry
    gwProc = startService("gateway", "apps/gateway", gatewayEnv);
    procs.push(gwProc);
    await waitReady(gwProc, `${origin(gwP)}/health/ready`);

    const entered = [];
    for (const entry of paperLedger) {
      const key = deterministicPaperKey(evId, entry.receiptNo);
      const res = await api(collAuth.accessToken, "POST", `/events/${evId}/gifts`, entry.payload, {
        "idempotency-key": key,
      });
      assert.equal(res.status, 201, `Expected 201 re-entering ${entry.receiptNo}`);
      entered.push({ ...entry, key, giftId: res.json.data.id });
    }

    // 4. Accidental duplicate re-entry of PAPER-2026-0001 returns original gift ID (no duplicate)
    const dup = await api(
      collAuth.accessToken,
      "POST",
      `/events/${evId}/gifts`,
      entered[0].payload,
      { "idempotency-key": entered[0].key },
    );
    assert.ok(dup.status === 200 || dup.status === 201);
    assert.equal(dup.json.data.id, entered[0].giftId);

    // 5. Accidental typo on PAPER-2026-0002 (45.50 instead of 35.50) rejected with 409 conflict
    const conflict = await api(
      collAuth.accessToken,
      "POST",
      `/events/${evId}/gifts`,
      { ...entered[1].payload, amount: "45.50" },
      { "idempotency-key": entered[1].key },
    );
    assert.equal(conflict.status, 409, "Changed amount on same paper receipt key must return 409");

    // 6. Independent reviewer verifies all 3 reconciled paper receipts
    for (const item of entered) {
      const ver = await api(
        ownerAuth.accessToken,
        "POST",
        `/events/${evId}/gifts/${item.giftId}/decisions`,
        { expectedVersion: 1, decision: "VERIFY", reason: null },
        { "idempotency-key": randomUUID() },
      );
      assert.equal(ver.status, 200);
    }

    // 7. Reconcile Gift authority totals (80,000 KHR, 35.50 USD, 1 physical gift with unknown null estimate)
    const rows = await giftDb.gift.findMany({
      where: { eventId: evId },
      include: { effectiveRevision: true },
    });
    assert.equal(rows.length, 3);
    assert.ok(rows.every((r) => r.status === "VERIFIED" && r.effectiveRevision));
    const khr = rows
      .filter((r) => r.type === "CASH" && r.effectiveRevision.currency === "KHR")
      .reduce((a, r) => a + BigInt(r.effectiveRevision.amount.toFixed(0)), 0n);
    const usdCents = rows
      .filter((r) => r.type === "CASH" && r.effectiveRevision.currency === "USD")
      .reduce(
        (a, r) => a + BigInt(Math.round(Number(r.effectiveRevision.amount.toFixed(2)) * 100)),
        0n,
      );
    const phys = rows.find((r) => r.type === "PHYSICAL");
    assert.equal(khr, 80000n);
    assert.equal(usdCents, 3550n);
    assert.equal(
      phys?.effectiveRevision?.estimateAmount,
      null,
      "BR-05: unknown estimate remains null",
    );

    console.log(
      "PASS WG-S12-06 venue outage & numbered manual paper-receipt drill: outage failed closed, 3 receipts reconciled (80000 KHR + 35.50 USD + 1 physical w/ null estimate), duplicate deduplicated, typo blocked with 409",
    );
  } finally {
    await Promise.all(procs.map((p) => stopService(p)));
    await Promise.all([
      authDb.$disconnect(),
      userDb.$disconnect(),
      collDb.$disconnect(),
      giftDb.$disconnect(),
    ]);
  }
});
