// Run with node infra/postgres/verify-s10-04.mjs --relays after the workspace build.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { PrismaClient as EventDb } from "../../apps/event-service/generated/prisma/index.js";
import { PrismaClient as NotificationDb } from "../../apps/notification-service/generated/prisma/index.js";
import { PrismaClient as AuditDb } from "../../apps/audit-service/generated/prisma/index.js";
import { RabbitMqDomainPublisher } from "../../packages/observability/dist/index.js";

async function until(label, check) {
  const deadline = Date.now() + 90000;
  do {
    if (await check()) return;
    await delay(400);
  } while (Date.now() < deadline);
  throw Error("Timed out waiting for " + label);
}

export async function withBroker(run) {
  const password = randomUUID();
  const docker = (...args) =>
    execFileSync("docker", args, { encoding: "utf8", windowsHide: true, timeout: 90000 }).trim();
  const container = docker(
    "run",
    "--rm",
    "--pull=never",
    "-d",
    "-p",
    "127.0.0.1::5672",
    "-e",
    "RABBITMQ_DEFAULT_USER=wgms_local",
    "-e",
    "RABBITMQ_DEFAULT_PASS=" + password,
    "public.ecr.aws/docker/library/rabbitmq:3-alpine",
  );
  assert.match(container, /^[0-9a-f]{64}$/);
  try {
    const port = docker("port", container, "5672/tcp").match(/^127\.0\.0\.1:(\d+)$/)?.[1];
    assert.ok(port);
    const url = "amqp://wgms_local:" + password + "@127.0.0.1:" + port;
    const queue = "wgms.audit.relay." + randomUUID();
    await until("broker startup", () => docker("logs", container).includes("started TCP listener"));
    const control = (action) => docker("exec", container, "rabbitmqctl", action);
    await run({ url, queue, verify: (ctx) => verify(ctx, url, control) });
  } finally {
    docker("stop", "-t", "5", container);
  }
}

async function verify(
  {
    api,
    tok,
    ids,
    evA,
    evB,
    eventUrl,
    guestPrisma,
    userPrisma,
    notificationUrl,
    auditOrigin,
    monitorToken,
    auditUrl,
  },
  url,
  control,
) {
  const events = new EventDb({ datasourceUrl: eventUrl });
  const notifications = new NotificationDb({ datasourceUrl: notificationUrl });
  const audit = new AuditDb({ datasourceUrl: auditUrl });
  const metrics = async () =>
    (
      await fetch(auditOrigin + "/metrics", {
        headers: { authorization: "Bearer " + monitorToken },
      })
    ).text();
  const entry = (sourceEventId) => audit.auditEntry.findUnique({ where: { sourceEventId } });
  const base = "/events/" + evA;
  const guest = async (name) => {
    const result = await api(tok.ownerA, "POST", base + "/guests", {
      name,
      expectedAttendanceStatus: "ACCEPTED",
    });
    assert.equal(result.status, 201);
    return result.json.data.id;
  };
  const find = (client, eventType, aggregateId) =>
    client.outboxEvent.findFirstOrThrow({ where: { eventType, aggregateId, eventIdScope: evA } });
  async function preference(db, eventType, path, body, admin = false) {
    const token = admin ? tok.platformAdminOnly : tok.ownerA;
    const key = { "idempotency-key": randomUUID() };
    const result = await api(token, "PATCH", path, body, key);
    assert.equal(result.status, 200, path + " PATCH " + result.status);
    if (db === notifications) {
      const replay = await api(token, "PATCH", path, body, key);
      assert.equal(replay.status, 200);
      assert.deepEqual(replay.json.data, result.json.data);
    }
    const rows = await db.outboxEvent.findMany({ where: { eventType } });
    assert.equal(rows.length, 1, eventType);
    const [row] = rows;
    assert.equal(row.eventIdScope, null);
    assert.equal(row.correlationId, result.json.correlationId);
    assert.equal(row.aggregateVersion, result.json.data.version);
    if (!admin) assert.equal(row.aggregateId, ids.ownerA);
    return [db, row, admin ? ids.platformAdminOnly : ids.ownerA, null];
  }
  async function delivered(db, r, actor = ids.ownerA, scope = evA) {
    await until(r.eventType + " confirmation and ingestion", async () => {
      const out = await db.outboxEvent.findUniqueOrThrow({ where: { id: r.id } });
      return out.publishedAt && (await entry(r.eventId));
    });
    const saved = await entry(r.eventId);
    assert.equal(saved.action, r.eventType);
    assert.equal(saved.actorId, actor);
    assert.equal(saved.eventId, scope);
    assert.equal(saved.correlationId, r.correlationId);
    assert.equal(saved.resourceId, r.aggregateId);
    if (scope === null) assert.equal(saved.safeChangeJson.version, r.aggregateVersion);
    assert.ok(!JSON.stringify(saved.safeChangeJson).includes("Synthetic Relay"));
  }
  try {
    await delivered(events, await find(events, "event.created", evA));
    await delivered(
      guestPrisma,
      await find(guestPrisma, "guest.created", await guest("Synthetic Relay One")),
    );
    console.log("PASS automatic Event and Guest publication and scoped Audit ingestion");
    const settings = base + "/settings";
    const current = await api(tok.ownerA, "GET", settings);
    assert.equal(current.status, 200);
    // The fixture inserts users directly, bypassing normal preference creation.
    await userPrisma.userPreference.create({ data: { userId: ids.ownerA } });
    const personal = await api(tok.ownerA, "GET", "/me/preferences");
    assert.equal(personal.status, 200);
    control("stop_app");
    await until("Audit notices broker loss", async () =>
      (await metrics()).includes("wgms_audit_subscribed 0"),
    );
    assert.equal((await fetch(auditOrigin + "/health/ready")).status, 503);
    const update = await api(tok.ownerA, "PATCH", settings, {
      expectedVersion: current.json.data.version,
      allowedCurrencies: ["KHR"],
    });
    assert.equal(update.status, 200);
    const guestId = await guest("Synthetic Relay Two");
    const pairs = [
      [events, await find(events, "event.settings_updated", evA)],
      [guestPrisma, await find(guestPrisma, "guest.created", guestId)],
      await preference(
        userPrisma,
        "user.platform_settings_updated",
        "/admin/settings",
        { expectedVersion: 1, theme: "dark" },
        true,
      ),
      await preference(userPrisma, "user.preferences_updated", "/me/preferences", {
        expectedVersion: personal.json.data.version,
        locale: "km",
      }),
      await preference(
        notifications,
        "notification.preferences_updated",
        "/me/notification-preferences",
        { channel: "IN_APP", kind: "GIFT_SUBMITTED", enabled: false, expectedVersion: 0 },
      ),
    ];
    for (const [db, r] of pairs) {
      await until(r.eventType + " retry", async () => {
        const pending = await db.outboxEvent.findUniqueOrThrow({ where: { id: r.id } });
        return pending.attemptCount > 0 && !pending.publishedAt && !pending.leaseUntil;
      });
      assert.equal(await entry(r.eventId), null);
    }
    console.log("PASS committed writes held for retry during RabbitMQ outage");
    control("start_app");
    for (const pair of pairs) await delivered(...pair);
    console.log(
      "PASS platform, personal and notification settings confirmed and ingested with original scope, actor, version and correlation",
    );
    assert.equal((await fetch(auditOrigin + "/health/ready")).status, 200);
    console.log("PASS broker recovery without service restart or manual outbox changes");
    const duplicates = async () =>
      Number((await metrics()).match(/wgms_audit_duplicates_total (\d+)/)?.[1]);
    const before = await duplicates();
    const publisher = new RabbitMqDomainPublisher(url);
    try {
      for (const [, r] of pairs) await publisher.publish(r);
    } finally {
      await publisher.close();
    }
    await until("duplicate consumption", async () => (await duplicates()) >= before + pairs.length);
    for (const [, r] of pairs) {
      assert.equal(await audit.auditEntry.count({ where: { sourceEventId: r.eventId } }), 1);
      const path = base + "/audit-logs?action=" + r.eventType;
      const visible = await api(tok.ownerA, "GET", path);
      assert.equal(visible.status, 200);
      const matches = (row) => row.sourceEventId === r.eventId;
      assert.equal(visible.json.data.filter(matches).length, r.eventIdScope ? 1 : 0);
      if (!r.eventIdScope) {
        const admin = "/admin/audit-logs?action=" + r.eventType;
        assert.equal((await api(tok.ownerA, "GET", admin)).status, 403);
        const platform = await api(tok.platformAdminOnly, "GET", admin);
        assert.equal(platform.status, 200);
        assert.equal(platform.json.data.filter(matches).length, 1);
      }
      assert.equal((await api(tok.ownerB, "GET", path)).status, 403);
      assert.equal(
        await audit.auditEntry.count({ where: { eventId: evB, sourceEventId: r.eventId } }),
        0,
      );
    }
    console.log("PASS five redeliveries deduplicated, platform and wedding audit views isolated");
  } finally {
    await Promise.all([events.$disconnect(), audit.$disconnect(), notifications.$disconnect()]);
  }
}
