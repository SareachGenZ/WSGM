import assert from "node:assert/strict";
import { randomUUID as uuid, createHmac } from "node:crypto";
import { InvitationMail } from "../../apps/notification-service/dist/invitation-mail.js";
import { parseServiceEnv } from "../../apps/notification-service/dist/config/env.js";
import { Inbox } from "../../apps/notification-service/dist/inbox.js";
import { Invitations } from "../../apps/invitation-service/dist/invitations.js";

export async function verifyGuestMail({
  api,
  tok,
  ids,
  evA,
  guestPrisma,
  userPrisma,
  guestOrigin,
  eventOrigin,
  userOrigin,
  invitationOrigin,
  gatewayOrigin,
  internalToken,
  mailToken,
  webhookSecret,
  notificationUrl,
  invitationUrl,
}) {
  const env = parseServiceEnv({
    DATABASE_URL: notificationUrl,
    INVITATION_EMAIL_ENABLED: "true",
    INVITATION_DELIVERY_TOKEN: mailToken,
    INVITATION_SERVICE_ORIGIN: invitationOrigin,
    USER_SERVICE_ORIGIN: userOrigin,
    GUEST_SERVICE_ORIGIN: guestOrigin,
    EVENT_SERVICE_ORIGIN: eventOrigin,
    INTERNAL_SERVICE_TOKEN: internalToken,
    NOTIFICATION_EMAIL_ENABLED: "true",
    RESEND_API_KEY: "re_fixture",
    RESEND_WEBHOOK_SECRET: webhookSecret,
    EMAIL_FROM: "sender@example.test",
    RESEND_VERIFIED_DOMAIN: "example.test",
  });
  const inbox = new Inbox(env),
    worker = new InvitationMail(env, inbox),
    service = new Invitations({ DATABASE_URL: invitationUrl });
  const base = "/events/" + evA,
    mail = "guest@example.test";
  const post = async (path, body, status, key = uuid()) => {
    const res = await api(tok.ownerA, "POST", base + path, body, { "idempotency-key": key });
    assert.equal(res.status, status, path + " status " + res.status);
    return res.json.data;
  };
  const queue = async (email = mail) => {
    const guest = await post(
      "/guests",
      { name: "Synthetic Guest", email, expectedAttendanceStatus: "ACCEPTED" },
      201,
    );
    const draft = await post("/invitations", { guestId: guest.id }, 201);
    const path = "/invitations/" + draft.id;
    const send = (key) => post(path + "/send", { expectedVersion: 1, channel: "EMAIL" }, 200, key);
    const key = uuid();
    await send(key);
    assert.ok((await send(key)).replayed);
    return { guestId: guest.id, id: draft.id, path, reference: draft.reference };
  };
  const latest = ({ id }) =>
    service.db.invitationDelivery.findFirstOrThrow({
      where: { invitationId: id },
      orderBy: { attempt: "desc" },
    });
  const advance = async (job) =>
    service.db.invitationDelivery.update({
      where: { id: (await latest(job)).id },
      data: { nextAttemptAt: new Date(0) },
    });
  const calls = [];
  const providerId = uuid();
  const fake = async (url, options) => {
    assert.equal(url, "https://api.resend.com/emails");
    calls.push(options);
    return calls.length === 1
      ? new Response("", { status: 503 })
      : Response.json({ id: providerId });
  };
  const poll = () => worker.runOne(fake);
  try {
    const denied = await fetch(invitationOrigin + "/internal/invitation-delivery", {
      method: "POST",
      headers: { authorization: "Bearer " + internalToken, "content-type": "application/json" },
      body: JSON.stringify({ action: "claim" }),
    });
    assert.equal(denied.status, 404);
    const job = await queue();
    const claim = await fetch(invitationOrigin + "/internal/invitation-delivery", {
      method: "POST",
      headers: { authorization: "Bearer " + mailToken, "content-type": "application/json" },
      body: JSON.stringify({ action: "claim" }),
    });
    assert.equal(claim.status, 200);
    const abandoned = (await claim.json()).data;
    assert.equal(abandoned.id, (await latest(job)).id);
    await poll();
    assert.equal(calls.length, 0);
    await service.db.invitationDelivery.update({
      where: { id: abandoned.id },
      data: { leaseUntil: new Date(0) },
    });
    await Promise.all([poll(), poll()]);
    const failed = await latest(job);
    assert.equal(failed.failureCode, "PROVIDER");
    assert.equal(failed.tries, 2);
    assert.equal(calls.length, 1);
    await poll();
    assert.equal(calls.length, 1);
    await advance(job);
    await poll();
    assert.equal((await latest(job)).status, "SENT");
    assert.equal(calls.length, 2);
    assert.equal(calls[0].headers["Idempotency-Key"], calls[1].headers["Idempotency-Key"]);
    assert.equal(calls[0].body, calls[1].body);
    assert.deepEqual(JSON.parse(calls[0].body).to, [mail]);
    assert.ok(!calls[0].body.includes(job.reference) && !calls[0].body.includes(job.guestId));
    console.log(
      "PASS scoped recipient, abandoned lease, concurrent claim, 503 recovery and stable key",
    );
    await poll();
    const pending = await latest(job);
    assert.equal(pending.status, "SENT");
    assert.ok(pending.nextAttemptAt > new Date());
    await advance(job);
    const time = String(Math.floor(Date.now() / 1000)),
      message = "msg_" + uuid();
    const body = JSON.stringify({ type: "email.delivered", data: { email_id: providerId } });
    const mac = createHmac("sha256", Buffer.from(webhookSecret.slice(6), "base64"))
      .update(message + "." + time + "." + body)
      .digest("base64");
    for (let i = 0; i < 2; i++) {
      const response = await fetch(gatewayOrigin + "/api/v1/webhooks/resend", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "svix-id": message,
          "svix-timestamp": time,
          "svix-signature": "v1," + mac,
        },
        body,
      });
      assert.equal(response.status, 204);
    }
    await poll();
    assert.equal((await latest(job)).status, "DELIVERED");
    const events = await service.db.outboxEvent.findMany({ where: { aggregateId: job.id } });
    assert.equal(events.filter((r) => r.eventType === "invitation.delivered").length, 1);
    assert.ok(!JSON.stringify(events).includes(mail));
    assert.equal(await service.db.rsvp.count({ where: { invitationId: job.id } }), 0);
    await post(job.path + "/resend", { expectedVersion: 4, channel: "EMAIL" }, 200);
    const resend = await latest(job);
    assert.notEqual(resend.id, failed.id);
    await post(job.path + "/cancel", { expectedVersion: 5 }, 200);
    await poll();
    assert.equal((await latest(job)).status, "CANCELLED");
    console.log("PASS signed callback replay, independent RSVP, resend and cancellation");
    const changed = await queue("changed@example.test");
    await guestPrisma.guest.update({
      where: { id: changed.guestId },
      data: { version: { increment: 1 }, email: "different@example.test" },
    });
    await poll();
    assert.equal((await latest(changed)).status, "FAILED");
    const revoked = await queue("revoked@example.test");
    const grant = await userPrisma.eventAssignment.findFirstOrThrow({
      where: { eventId: evA, userId: ids.ownerA, status: "ACTIVE" },
    });
    await userPrisma.eventAssignment.update({
      where: { id: grant.id },
      data: { status: "REVOKED", revokedAt: new Date() },
    });
    await poll();
    assert.equal((await latest(revoked)).status, "FAILED");
    assert.equal(calls.length, 2);
    console.log("PASS changed guest and revoked actor blocked before transport");
  } finally {
    await service.onModuleDestroy();
    await inbox.onModuleDestroy();
  }
}
