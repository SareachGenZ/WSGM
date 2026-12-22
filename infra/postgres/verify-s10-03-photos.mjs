import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { AppModule as EventModule } from "../../apps/event-service/dist/app.module.js";
import { AppModule as GiftModule } from "../../apps/gift-service/dist/app.module.js";
import { PrismaClient as EventDb } from "../../apps/event-service/generated/prisma/index.js";
import { PrismaClient as GiftDb } from "../../apps/gift-service/generated/prisma/index.js";
import { digest } from "../../apps/file-service/dist/storage.js";

export async function verifyPhotos({
  NestFactory,
  urls,
  origin,
  originalFetch,
  headers,
  fileDb,
  lifecycle,
  setClean,
}) {
  const events = new EventDb({ datasourceUrl: urls.event });
  const gifts = new GiftDb({ datasourceUrl: urls.gift });
  const storageFetch = globalThis.fetch;
  const servers = [];
  const a = uuid(),
    b = uuid(),
    owner = headers["x-actor-id"],
    other = uuid(),
    viewer = uuid();
  const guestId = uuid(),
    sessionId = uuid();
  let revoked = false;
  const launch = async (module, database) => {
    process.env.DATABASE_URL = database;
    const app = await NestFactory.create(module, { logger: false, abortOnError: false });
    servers.push(app);
    await app.listen(0, "127.0.0.1");
    return app.getUrl();
  };
  try {
    Object.assign(process.env, {
      FILE_SERVICE_ORIGIN: origin,
      GUEST_SERVICE_ORIGIN: "http://guest.test",
      COLLECTION_SERVICE_ORIGIN: "http://collection.test",
      BROKER_URL: "",
    });
    const event = await launch(EventModule, urls.event);
    const gift = await launch(GiftModule, urls.gift);
    const services = new Map([
      ["http://event.test", event],
      ["http://gift.test", gift],
    ]);
    globalThis.fetch = async (input, options = {}) => {
      const url = new URL(input);
      if (services.has(url.origin))
        return originalFetch(new URL(url.pathname + url.search, services.get(url.origin)), options);
      if ([origin, event, gift].includes(url.origin)) return originalFetch(input, options);
      const parts = url.pathname.split("/");
      if (url.hostname === "user.test") {
        const userId = parts[3],
          eventId = url.searchParams.get("eventId");
        const owns = (userId === owner && eventId === a) || (userId === other && eventId === b);
        const reads = userId === viewer && eventId === a && !revoked;
        return Response.json({
          data: {
            userId,
            authzVersion: 1,
            isActive: true,
            platformPermissions: [],
            eventRoles: [owns ? "OWNER" : "VIEWER"],
            hasEventAccess: owns || reads,
            eventPermissions: [
              "events.read",
              "files.download",
              "gifts.read",
              ...(owns
                ? [
                    "events.update",
                    "events.transition",
                    "files.upload",
                    "files.delete",
                    "gifts.submit",
                  ]
                : []),
            ],
          },
        });
      }
      if (
        url.hostname === "guest.test" &&
        url.pathname === "/internal/events/" + a + "/guests/" + guestId
      )
        return Response.json({ data: { eventId: a, id: guestId, archivedAt: null } });
      if (
        url.hostname === "collection.test" &&
        url.pathname === "/internal/events/" + a + "/sessions/" + sessionId + "/collectors/" + owner
      )
        return Response.json({ data: { eventId: a, sessionId, actorId: owner, admitted: true } });
      return storageFetch(input, options);
    };
    await events.weddingEvent.createMany({
      data: [
        [a, owner],
        [b, other],
      ].map(([id, ownerId]) => ({
        id,
        ownerId,
        title: "Synthetic wedding",
        coupleNames: ["A", "B"],
        startsAt: new Date(),
      })),
    });
    const call = async (url, method, expected, body, actor = owner, key = uuid()) => {
      const response = await fetch(url, {
        method,
        headers: {
          ...headers,
          "x-actor-id": actor,
          "idempotency-key": key,
          "content-type": "application/json",
          "x-correlation-id": uuid(),
        },
        body: JSON.stringify(body),
      });
      assert.equal(
        response.status,
        expected,
        method + " " + new URL(url).pathname + " got " + response.status + " expected " + expected,
      );
      if (response.headers.get("content-type")?.startsWith("image/"))
        return Buffer.from(await response.arrayBuffer());
      return (await response.json()).data;
    };
    const wedding = event + "/events/" + a;
    await call(wedding + "/transitions", "POST", 200, { expectedVersion: 1, toStatus: "UPCOMING" });
    await call(wedding + "/transitions", "POST", 200, { expectedVersion: 2, toStatus: "ACTIVE" });
    const base = (id) => origin + "/events/" + id + "/files/";
    const bytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    );
    const upload = async (
      eventId,
      ownerType,
      ownerId,
      { pending = false, quarantined = false } = {},
    ) => {
      const actor = eventId === a ? owner : other;
      const { fileId, uploadUrl } = await call(
        base(eventId) + "upload-intents",
        "POST",
        201,
        {
          ownerType,
          ownerId,
          mimeType: "image/png",
          sizeBytes: bytes.length,
          checksum: digest(bytes),
        },
        actor,
      );
      const put = await fetch(uploadUrl, {
        method: "PUT",
        body: bytes,
        headers: { "content-type": "image/png", "x-goog-if-generation-match": "0" },
      });
      assert.equal(put.ok, true);
      const key = uuid();
      const finish = (status) =>
        call(base(eventId) + fileId + "/complete", "POST", status, {}, actor, key);
      if (pending) await finish(409);
      if (quarantined) {
        setClean(false);
        try {
          await finish(422);
        } finally {
          setClean(true);
        }
      } else {
        assert.equal((await finish(200)).status, "READY");
        assert.equal((await finish(200)).fileId, fileId);
      }
      return fileId;
    };
    const photo = await upload(a, "EVENT", a, { pending: true });
    const foreign = await upload(b, "EVENT", b);
    const unsafe = await upload(a, "EVENT", a, { quarantined: true });
    const gallery = () => call(base(a) + "images", "GET", 200, undefined, viewer);
    assert.deepEqual((await gallery()).images, [{ id: photo, eventId: a }]);
    const cover = (coverImage, expectedVersion, status, actor) =>
      call(wedding, "PATCH", status, { coverImage, expectedVersion }, actor);
    await cover(foreign, 3, 422);
    await cover(unsafe, 3, 422);
    await cover(photo, 3, 403, viewer);
    assert.equal((await cover(photo, 3, 200)).coverFileId, photo);
    await cover(null, 3, 409);
    assert.equal((await call(wedding, "GET", 200)).coverFileId, photo);
    assert.equal((await cover(null, 4, 200)).coverFileId, null);
    assert.equal(
      await events.outboxEvent.count({
        where: { aggregateId: a, eventType: "event.metadata_updated" },
      }),
      2,
    );
    const link = async (id, status = 200, actor = viewer) =>
      (await call(base(a) + id + "/download", "POST", status, {}, actor))?.downloadUrl;
    const redeem = (url, status, actor = viewer) =>
      call(origin + url.slice("/api/v1".length), "GET", status, undefined, actor);
    assert.deepEqual(await redeem(await link(photo), 200), bytes);
    await link(foreign, 404);
    console.log(
      "Wedding gallery, scanner retry, quarantine, cover version, outbox and scope passed",
    );

    const key = uuid(),
      giftPhoto = await upload(a, "GIFT", key);
    const foreignGift = await upload(b, "GIFT", key);
    await link(giftPhoto, 404);
    await cover(giftPhoto, 5, 422);
    assert.deepEqual((await gallery()).images, [{ id: photo, eventId: a }]);
    const endpoint = gift + "/events/" + a + "/gifts";
    const expected = [photo];
    for (let i = 0; i < 12; i++) expected.push(await upload(a, "EVENT", a));
    const first = await gallery();
    assert.equal(first.images.length, 12);
    assert.equal(first.next, first.images.at(-1).id);
    const second = await call(
      base(a) + "images?after=" + first.next,
      "GET",
      200,
      undefined,
      viewer,
    );
    assert.equal(second.next, null);
    assert.deepEqual(
      [...first.images, ...second.images].map((row) => row.id),
      expected.sort(),
    );
    console.log("Gallery pagination returned 13 unique wedding photos across two pages");
    const draft = {
      type: "PHYSICAL",
      guestId,
      sessionId,
      description: "Synthetic gift",
      collectedAt: new Date().toISOString(),
    };
    const submit = (fileIds, status, token = key, extra = {}) =>
      call(endpoint, "POST", status, { ...draft, fileIds, ...extra }, owner, token);
    await submit([giftPhoto, foreignGift], 422);
    const find = (id) => fileDb.fileObject.findUniqueOrThrow({ where: { id } });
    assert.equal((await find(giftPhoto)).evidenceHold, false);
    await submit([giftPhoto], 422, uuid());
    await submit([photo], 422);
    await submit([giftPhoto], 422, key, { categoryId: uuid() });
    assert.equal((await find(giftPhoto)).evidenceHold, true);
    assert.equal(await gifts.giftAttachment.count(), 0);
    await link(giftPhoto, 404);
    const saved = await submit([giftPhoto], 201);
    assert.equal(saved.status, "PENDING");
    assert.equal((await submit([giftPhoto], 201)).id, saved.id);
    assert.equal(
      await gifts.giftAttachment.count({
        where: { eventId: a, giftId: saved.id, fileId: giftPhoto },
      }),
      1,
    );
    assert.equal(await gifts.outboxEvent.count({ where: { aggregateId: saved.id } }), 1);
    const detail = await call(endpoint + "/" + saved.id, "GET", 200, undefined, viewer);
    assert.deepEqual(detail.fileIds, [giftPhoto]);
    await call(base(a) + giftPhoto, "DELETE", 409);
    await fileDb.fileObject.update({ where: { id: giftPhoto }, data: { expiresAt: new Date(0) } });
    await lifecycle.sweep();
    assert.equal((await find(giftPhoto)).status, "READY");
    const url = await link(giftPhoto);
    assert.deepEqual(await redeem(url, 200), bytes);
    await redeem(url, 403, owner);
    revoked = true;
    await redeem(url, 403);
    await link(giftPhoto, 403);
    await call(endpoint + "/" + saved.id, "GET", 403, undefined, viewer);
    await call(base(a) + "images", "GET", 403, undefined, viewer);
    console.log("Gift binding, rollback, retry, held evidence, download and revocation passed");
  } finally {
    globalThis.fetch = storageFetch;
    await Promise.all([
      ...servers.map((app) => app.close()),
      events.$disconnect(),
      gifts.$disconnect(),
    ]);
  }
}
