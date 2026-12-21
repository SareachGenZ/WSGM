import assert from "node:assert/strict";
import { buildOutboxWireEnvelope } from "../../packages/observability/dist/index.js";
import { normalizeIncomingAuditEnvelope } from "../../apps/audit-service/dist/domain/audit/audit-entry.entity.js";
import { randomUUID } from "node:crypto";
import { PrismaClient as Notifications } from "../../apps/notification-service/generated/prisma/index.js";
import { PrismaClient as Events } from "../../apps/event-service/generated/prisma/index.js";

export async function verifySettings({
  api,
  tok,
  ids,
  evA,
  evB,
  userPrisma,
  userOrigin,
  internalToken,
  eventUrl,
  notificationUrl,
}) {
  const get = async (token, path, status = 200) => {
    const r = await api(token, "GET", path);
    assert.equal(r.status, status, path + " GET " + r.status);
    return r.json?.data;
  };
  const patch = async (token, path, body, status = 200, key = randomUUID()) => {
    const r = await api(token, "PATCH", path, body, { "idempotency-key": key });
    assert.equal(r.status, status, path + " PATCH " + r.status + " expected " + status);
    return r.json?.data;
  };
  const admin = tok.platformAdminOnly,
    path = "/admin/settings",
    me = "/me/preferences";
  await userPrisma.userPreference.create({ data: { userId: ids.ownerA } });
  const before = await get(tok.ownerA, me);
  await get(null, path, 401);
  await get(tok.ownerA, path, 403);
  await patch(tok.ownerA, path, { locale: "km", expectedVersion: 1 }, 403);
  assert.equal(
    (
      await fetch(userOrigin + path, {
        headers: { authorization: "Bearer " + internalToken, "x-actor-id": ids.ownerA },
      })
    ).status,
    403,
  );
  await get(admin, path + "?userId=" + ids.ownerB, 400);
  const initial = await api(admin, "GET", path);
  assert.equal(initial.status, 200);
  assert.match(initial.headers.get("cache-control"), /no-store/);
  const { policy, ...defaults } = initial.json.data;
  assert.deepEqual(defaults, {
    locale: "en",
    theme: "system",
    timezone: "Asia/Phnom_Penh",
    version: 1,
  });
  assert.equal(policy.currencies.USD.decimals, 2);
  assert.equal(policy.currencies.KHR.decimals, 0);
  assert.equal(policy.maxUploadBytes, 10485760);
  for (const invalid of [
    {},
    { theme: "red" },
    { locale: "fr" },
    { timezone: "Mars/Unknown" },
    { timezone: "+04:00" },
    { expectedVersion: 2147483647, theme: "light" },
    { policy },
    { maxUploadBytes: 100 },
    { locale: "km", userId: ids.ownerB },
    { emailEnabled: true },
  ])
    await patch(admin, path, { expectedVersion: 1, ...invalid }, 422);
  await patch(admin, path, { theme: "light" }, 422);
  const change = { locale: "km", theme: "dark", timezone: "Asia/Bangkok", expectedVersion: 1 };
  const results = await Promise.all([1, 2].map(() => api(admin, "PATCH", path, change)));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.deepEqual(await get(admin, path), {
    locale: "km",
    theme: "dark",
    timezone: "Asia/Bangkok",
    version: 2,
    policy,
  });
  assert.deepEqual(await get(tok.ownerA, me), before);
  for (const locale of [undefined, "en"]) {
    const r = await api(admin, "POST", "/users", {
      displayName: "Settings Fixture",
      email: randomUUID() + "@example.test",
      locale,
    });
    assert.equal(r.status, 201);
    const pref = r.json.data.preferences;
    assert.equal(pref.locale, locale ?? "km");
    assert.equal(pref.theme, "dark");
    assert.equal(pref.timezone, "Asia/Bangkok");
  }
  const audit = await oneAudit(userPrisma, "user.platform_settings_updated", ids.platformAdminOnly);
  assert.deepEqual(audit.safeChangeJson, { fields: ["locale", "theme", "timezone"], version: 2 });
  assert.equal(audit.correlationId, results.find((r) => r.status === 200).json.correlationId);
  console.log("Platform permissions, policy, concurrent edits, audit and new user defaults passed");
  const self = { expectedVersion: before.version, locale: "km" };
  await patch(tok.ownerA, me, { ...self, userId: ids.ownerB }, 422);
  await patch(tok.ownerA, me, { ...self, locale: "fr" }, 422);
  assert.equal((await patch(tok.ownerA, me, self)).locale, "km");
  await patch(tok.ownerA, me, self, 409);
  await oneAudit(userPrisma, "user.preferences_updated", ids.ownerA);
  const event = "/events/" + evA + "/settings",
    other = "/events/" + evB + "/settings";
  const unchanged = await get(tok.ownerB, other);
  const { version } = await get(tok.ownerA, event);
  const update = { expectedVersion: version, allowedCurrencies: ["USD"] };
  await patch(tok.ownerB, event, update, 403);
  await patch(tok.viewer, event, update, 403);
  assert.equal((await get(tok.viewer, "/events/" + evA)).allowedCurrencies, undefined);
  for (const allowedCurrencies of [[], ["EUR"], ["USD", "USD"]])
    await patch(tok.ownerA, event, { ...update, allowedCurrencies }, 422);
  await patch(tok.ownerA, event, { ...update, precisionPolicy: { USD: 0 } }, 422);
  assert.deepEqual((await patch(tok.ownerA, event, update)).allowedCurrencies, ["USD"]);
  assert.deepEqual((await get(tok.ownerA, "/events/" + evA)).allowedCurrencies, ["USD"]);
  await patch(tok.ownerA, event, update, 409);
  assert.deepEqual(await get(tok.ownerB, other), unchanged);
  const events = new Events({ datasourceUrl: eventUrl });
  try {
    assert.equal((await oneAudit(events, "event.settings_updated", ids.ownerA)).eventId, evA);
  } finally {
    await events.$disconnect();
  }
  console.log("Personal and event settings, scope, currencies, versions and audit passed");
  const prefs = "/me/notification-preferences",
    key = randomUUID();
  const pref = { channel: "IN_APP", kind: "GIFT_SUBMITTED", enabled: false, expectedVersion: 0 };
  await patch(tok.ownerA, prefs, { ...pref, channel: "SMS" }, 422);
  await patch(tok.ownerA, prefs, { ...pref, userId: ids.ownerB }, 422);
  for (let i = 0; i < 2; i++)
    assert.deepEqual(await patch(tok.ownerA, prefs, pref, 200, key), { version: 1 });
  await patch(tok.ownerA, prefs, pref, 409);
  const notifications = new Notifications({ datasourceUrl: notificationUrl });
  try {
    await oneAudit(notifications, "notification.preferences_updated", ids.ownerA);
  } finally {
    await notifications.$disconnect();
  }
  console.log("Notification policy, idempotency and single audit event passed");
}
async function oneAudit(db, eventType, actor) {
  const rows = await db.outboxEvent.findMany({ where: { eventType } });
  assert.equal(rows.length, 1, eventType);
  const entry = normalizeIncomingAuditEnvelope(buildOutboxWireEnvelope(rows[0]));
  assert.equal(entry.actorId, actor, eventType);
  assert.equal(entry.action, eventType);
  assert.equal(entry.sourceEventId, rows[0].eventId);
  return entry;
}
