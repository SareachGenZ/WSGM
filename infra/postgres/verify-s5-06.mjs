import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "../../apps/collection-service/generated/prisma/index.js";

export async function verifyGiftWeb({
  webOrigin,
  webOwnerB,
  webCollector,
  webViewer,
  evA,
  evB,
  ids,
  g1,
  api,
  tok,
  collectionUrl,
}) {
  const route = "/events/" + evA + "/gifts";
  for (const path of [route, route + "/new", route + "/" + randomUUID()]) {
    const res = await fetch(webOrigin + path, { redirect: "manual" });
    assert.ok([303, 307, 308].includes(res.status));
  }
  const base = webOrigin + "/api/bff/gifts/" + evA + "/";
  const headers = { cookie: webCollector.cookie, "x-wgms-partition": webCollector.partition };
  const get = (resource, custom = headers) => fetch(base + resource, { headers: custom });
  assert.equal((await get("list")).status, 200);
  assert.equal((await get("list", { ...headers, "x-wgms-partition": "wrong" })).status, 409);
  assert.equal(
    (await get("options", { cookie: webViewer.cookie, "x-wgms-partition": webViewer.partition }))
      .status,
    403,
  );
  assert.equal((await get("list?eventId=" + evB)).status, 400);
  for (const [index, toStatus] of ["UPCOMING", "ACTIVE"].entries()) {
    const result = await api(tok.ownerA, "POST", "/events/" + evA + "/transitions", {
      expectedVersion: index + 1,
      toStatus,
    });
    assert.equal(result.status, 200);
  }
  const db = new PrismaClient({ datasourceUrl: collectionUrl });
  try {
    const session = await db.collectionSession.create({
      data: { eventId: evA, name: "Welcome desk", status: "OPEN", openedAt: new Date() },
    });
    await db.collectorAssignment.create({
      data: { sessionId: session.id, eventId: evA, userId: ids.collector, status: "ACTIVE" },
    });
    const options = await (await get("options")).json();
    assert.equal(options.data.sessions[0].id, session.id);
    const key = randomUUID();
    const draft = {
      guestId: g1.id,
      sessionId: session.id,
      type: "CASH",
      currency: "USD",
      amount: "12.5",
      collectedAt: new Date().toISOString(),
    };
    const post = (origin, body) =>
      fetch(base + "list", {
        method: "POST",
        headers: { ...headers, origin, "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify(body),
      });
    assert.equal((await post("https://example.invalid", draft)).status, 403);
    const saved = await post(webOrigin, draft);
    assert.equal(saved.status, 201);
    const { data } = await saved.json();
    assert.equal(data.amount, "12.50");
    assert.equal(data.status, "PENDING");
    assert.deepEqual((await (await post(webOrigin, draft)).json()).data, data);
    assert.equal((await post(webOrigin, { ...draft, amount: "13" })).status, 409);
    assert.equal((await (await get("list")).json()).data.length, 1);
    assert.equal((await (await get(data.id)).json()).data.id, data.id);
    // AT-01: deny both the real event path and a foreign ID under the caller's event.
    for (const [eventId, expected] of [
      [evA, 403],
      [evB, 404],
    ]) {
      const gateway = await api(tok.ownerB, "GET", "/events/" + eventId + "/gifts/" + data.id);
      const web = await fetch(webOrigin + "/api/bff/gifts/" + eventId + "/" + data.id, {
        headers: { cookie: webOwnerB.cookie, "x-wgms-partition": webOwnerB.partition },
        redirect: "manual",
      });
      for (const [layer, status, body] of [
        ["Gateway", gateway.status, gateway.text],
        ["Web", web.status, await web.text()],
      ]) {
        assert.equal(status, expected, layer + " gift isolation returned " + status);
        assert.equal(JSON.parse(body).data, undefined);
        for (const marker of [data.id, g1.id, session.id, ids.collector, data.amount])
          assert.ok(!body.includes(marker), layer + " disclosed private gift data");
      }
    }
    console.log(
      "PASS AT-01 foreign owner denied and foreign gift hidden under own event on Gateway and Web",
    );
    console.log("PASS WG-S5-06 authenticated web routes, origin, permissions, retries and reads");
    return { draft, key, giftId: data.id };
  } finally {
    await db.$disconnect();
  }
}
