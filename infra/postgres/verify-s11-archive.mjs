import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient as EventDb } from "../../apps/event-service/generated/prisma/index.js";
import { PrismaClient as GiftDb } from "../../apps/gift-service/generated/prisma/index.js";
import { transitionEvent } from "../../apps/event-service/dist/lifecycle.js";

export async function verifyArchive({ api, tok, ids, eventId, eventUrl, giftUrl, submission }) {
  const events = new EventDb({ datasourceUrl: eventUrl });
  const gifts = new GiftDb({ datasourceUrl: giftUrl });
  const base = "/events/" + eventId;
  const change = (token, expectedVersion, toStatus, reason, correlationId = randomUUID()) =>
    api(
      token,
      "POST",
      base + "/transitions",
      { expectedVersion, toStatus, reason },
      { "x-correlation-id": correlationId },
    );
  const submit = (key) =>
    api(tok.collector, "POST", base + "/gifts", submission.draft, { "idempotency-key": key });
  const counts = async () =>
    Promise.all([
      gifts.gift.count({ where: { eventId } }),
      gifts.idempotencyRecord.count({ where: { eventId } }),
      gifts.outboxEvent.count({ where: { eventIdScope: eventId } }),
    ]);
  async function denied(status) {
    const current = await api(tok.ownerA, "GET", base);
    assert.equal(current.json.data.status, status);
    for (const key of [randomUUID(), submission.key]) {
      const result = await submit(key);
      assert.equal(result.status, 403, status + " gift denial");
      assert.equal(result.json.data, undefined);
      assert.ok(!result.text.includes(submission.giftId));
    }
    assert.deepEqual(await counts(), [1, 1, 1]);
  }
  try {
    // Reuse a successful Web submission to prove the same collector and payload work.
    const replay = await submit(submission.key);
    assert.equal(replay.json.data?.id, submission.giftId);
    assert.deepEqual(await counts(), [1, 1, 1]);
    assert.equal((await change(tok.ownerA, 3, "COMPLETED")).status, 200);
    assert.equal((await change(tok.ownerA, 4, "ARCHIVED")).status, 409);
    await denied("COMPLETED");
    console.log("PASS AT-14 public archive remains blocked pending D07 readiness");

    // Only the disposable setup supplies simulated owner access and readiness.
    await transitionEvent(
      events,
      {
        correlationId: randomUUID(),
        currentAccess: async () => ({
          actorId: ids.ownerA,
          eventId,
          active: true,
          role: "OWNER",
          permissions: ["events.transition"],
        }),
        archiveReady: async () => true,
      },
      { eventId, expectedVersion: 4, toStatus: "ARCHIVED" },
    );
    await denied("ARCHIVED");
    const reason = "Correct the closing report";
    assert.equal((await change(tok.collector, 5, "COMPLETED", reason)).status, 403);
    assert.equal((await change(tok.ownerA, 5, "COMPLETED")).status, 400);
    assert.equal((await change(tok.ownerA, 5, "ACTIVE", reason)).status, 409);
    await denied("ARCHIVED");
    console.log("PASS AT-14 archived gifts and retries denied, invalid reopen attempts rejected");

    const correlationId = randomUUID();
    const reopened = await change(tok.ownerA, 5, "COMPLETED", reason, correlationId);
    assert.equal(reopened.status, 200);
    assert.equal(reopened.json.data.version, 6);
    await denied("COMPLETED");
    const transition = { actorId: ids.ownerA, fromStatus: "ARCHIVED", toStatus: "COMPLETED" };
    const history = await events.eventStatusHistory.findMany({
      where: { eventId, version: 6, correlationId, reason, ...transition },
    });
    assert.equal(history.length, 1);
    const audit = await events.outboxEvent.findMany({
      where: {
        eventIdScope: eventId,
        aggregateVersion: 6,
        eventType: "event.status_changed",
        correlationId,
      },
    });
    assert.equal(audit.length, 1);
    assert.deepEqual(audit[0].payloadJson, { ...transition, historyId: history[0].id });
    console.log(
      "PASS AT-14 owner reopening recorded in history and redacted outbox, submissions remain closed",
    );
  } finally {
    await Promise.all([events.$disconnect(), gifts.$disconnect()]);
  }
}
