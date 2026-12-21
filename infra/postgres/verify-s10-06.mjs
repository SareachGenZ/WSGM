import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
export async function verifyAudit({
  webOrigin,
  loginWeb,
  extractPartitionFromHtml,
  api,
  ids,
  tok,
  evA,
  evB,
  auditOrigin,
  internalToken,
  monitorToken,
  gatewayMonitor,
}) {
  const direct = (path, token, body, extra = {}) =>
    fetch(auditOrigin + path, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", authorization: "Bearer " + token, ...extra },
      body: body ? JSON.stringify(body) : undefined,
    });
  const read = async (token, path, status = 200, headers = {}) => {
    const r = await api(token, "GET", path, undefined, headers);
    assert.equal(r.status, status, path + " status " + r.status);
    return r;
  };
  const ready = "/health/audit/ready";
  await read(null, ready, 404);
  assert.equal((await read(gatewayMonitor, ready)).json.data.service, "audit-service");
  assert.equal((await direct("/metrics", internalToken)).status, 404);
  const secret = "private@example.test";
  // AT-21. A rejected envelope must never echo submitted fields in errors or metrics.
  const markers = [secret, "synthetic-secret-21", "99999.99", "Synthetic Guest"];
  const rejected = await direct("/internal/audit/events", internalToken, {
    eventType: "gift.submitted",
    payload: { email: markers[0], token: markers[1], amount: markers[2], guestName: markers[3] },
  });
  assert.equal(rejected.status, 422);
  const error = await rejected.text();
  const afterFailure = await (await direct("/metrics", monitorToken)).text();
  assert.match(afterFailure, /wgms_audit_ingest_failures_total 1\n/);
  for (const value of [...markers, internalToken, monitorToken])
    assert.ok(!error.includes(value) && !afterFailure.includes(value));
  console.log(
    "AT-21 rejected event returned a sanitized error and incremented the private failure counter",
  );
  const seed = async (scope, action = "guest.created") => {
    const event = {
      eventId: randomUUID(),
      eventIdScope: scope,
      eventType: action,
      schemaVersion: 1,
      aggregateId: randomUUID(),
      correlationId: randomUUID(),
      occurredAt: "2026-12-21T00:00:00.000Z",
      payload: {
        actorId: ids.ownerA,
        resourceType: "Guest",
        safeChangeJson: { email: secret, password: "sensitive", amount: "99999.99", note: "=1+1" },
      },
    };
    const send = () => direct("/internal/audit/events", internalToken, event);
    assert.equal((await send()).status, 202);
    assert.equal((await (await send()).json()).data.duplicate, true);
    return event;
  };
  const first = await seed(evA),
    second = await seed(evA),
    foreign = await seed(evB),
    platform = await seed(null, "user.created");
  const logs = "/events/" + evA + "/audit-logs",
    admin = "/admin/audit-logs",
    csv = "?format=csv";
  await read(null, logs + csv, 401);
  await read(tok.ownerB, logs + csv, 403);
  await read(tok.platformAdminOnly, logs + csv, 403);
  await read(tok.ownerA, admin + csv, 403);
  await read(tok.ownerA, logs + csv + "&eventId=" + evB, 403);
  await read(tok.ownerA, logs + csv + "&limit=101", 400);
  assert.equal(
    (await direct(logs + csv, internalToken, undefined, { "x-actor-id": ids.ownerB })).status,
    403,
  );
  const correlation = randomUUID();
  const url = logs + csv + "&limit=1&action=guest.created";
  const page = await read(tok.ownerA, url, 200, { "x-correlation-id": correlation });
  assert.match(page.headers.get("content-type"), /^text\/csv/);
  assert.match(page.headers.get("content-disposition"), /^attachment/);
  assert.match(page.headers.get("cache-control"), /no-store/);
  assert.equal(page.headers.get("x-correlation-id"), correlation);
  assert.equal(page.headers.get("x-audit-has-more"), "true");
  const lines = page.text.trim().split("\r\n");
  assert.equal(lines.length, 2);
  const [occurredAt, id] = lines[1].split(",");
  const next = await read(
    tok.ownerA,
    url + "&cursorOccurredAt=" + encodeURIComponent(occurredAt) + "&cursorId=" + id,
  );
  assert.equal(next.headers.get("x-audit-has-more"), "false");
  const combined = page.text + next.text;
  for (const row of [first, second]) {
    assert.ok(combined.includes(row.eventId));
    assert.ok(combined.includes(row.correlationId));
  }
  for (const value of [secret, "sensitive", "99999.99", "=1+1", foreign.eventId, platform.eventId])
    assert.ok(!combined.includes(value));
  const exported = await read(tok.platformAdminOnly, admin + csv);
  assert.ok(exported.text.includes(platform.eventId));
  assert.ok(!exported.text.includes(evA) && !exported.text.includes(evB));
  const receipts = (await read(tok.ownerA, logs + "?action=audit.exported")).json.data;
  assert.equal(receipts.length, 2);
  assert.ok(receipts.some((r) => r.actorId === ids.ownerA && r.correlationId === correlation));
  const metrics = await (await direct("/metrics", monitorToken)).text();
  assert.match(metrics, /wgms_audit_ready 1\n/);
  assert.match(metrics, /wgms_audit_exports_total 3\n/);
  assert.match(metrics, /wgms_audit_duplicates_total 4\n/);
  for (const value of [secret, evA, ids.ownerA, correlation, internalToken])
    assert.ok(!metrics.includes(value));
  for (const [role, scope, path, filter, record] of [
    ["ownerA", evA, "/events/" + evA + "/audit", "guest.created", first],
    ["platformAdminOnly", "admin", "/admin/audit", "user.created", platform],
  ]) {
    const cookie = await loginWeb(role);
    const html = await (
      await fetch(webOrigin + path + "?action=" + filter, { headers: { cookie } })
    ).text();
    assert.ok(
      html.includes("Download CSV") && html.includes(record.correlationId),
      role + " audit history",
    );
    for (const value of [secret, "99999.99", foreign.correlationId])
      assert.ok(!html.includes(value));
    const partition = extractPartitionFromHtml(html);
    assert.ok(partition);
    const download = (target, origin = webOrigin, session = partition) =>
      fetch(webOrigin + "/api/bff/audit", {
        method: "POST",
        headers: { cookie, origin },
        body: new URLSearchParams({
          scope: target,
          filters: "action=" + filter,
          partition: session,
        }),
      });
    assert.equal((await download(scope, "https://untrusted.invalid")).status, 403);
    assert.equal((await download(scope, webOrigin, "old")).status, 409);
    assert.equal((await download(scope === "admin" ? evA : "admin")).status, 403);
    const csvResponse = await download(scope);
    assert.equal(csvResponse.status, 200);
    assert.match(csvResponse.headers.get("content-type"), /^text\/csv/);
    assert.ok((await csvResponse.text()).includes(record.eventId));
  }
  console.log(
    "Authenticated Web history, filters, partition, origin, scope and CSV download passed",
  );
  console.log(
    "Scoped CSV, negative permissions, pagination, receipts, correlation, redaction, health and private metrics passed",
  );
}
