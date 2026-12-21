import { randomUUID } from "node:crypto";
import { auditCsv } from "../../domain/audit/export.js";
import { normalizeIncomingAuditEnvelope } from "../../domain/audit/audit-entry.entity.js";
import { AuditService } from "./audit.service.js";

const eventId = randomUUID(),
  actorId = randomUUID(),
  correlationId = randomUUID();
const row = {
  id: randomUUID(),
  eventId,
  actorId,
  correlationId,
  sourceEventId: randomUUID(),
  resourceId: randomUUID(),
  action: "gift.verified",
  resourceType: "Gift",
  safeChangeJson: { guestName: "private", amount: 12345 },
  occurredAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
};
it("omits untrusted text, spreadsheet formulas and nested changes", () => {
  const text = auditCsv(
    [
      {
        ...row,
        action: "=private()",
        resourceType: "@private",
        resourceId: "\r\nprivate",
        correlationId: "+private",
      },
    ],
    eventId,
  ).toString();
  expect(text).not.toMatch(/private|12345/);
  expect(text.trim().split("\r\n")).toHaveLength(2);
  expect(text).toContain(actorId);
  expect(() => auditCsv([row], null)).toThrow("scope");
  expect(() => auditCsv([row], randomUUID())).toThrow("scope");
});
it("rejects malformed wedding scopes instead of storing platform records", () => {
  expect(() =>
    normalizeIncomingAuditEnvelope({
      eventId: randomUUID(),
      eventType: "gift.verified",
      schemaVersion: 1,
      aggregateId: randomUUID(),
      correlationId,
      eventIdScope: "invalid",
      occurredAt: row.occurredAt,
      payload: {},
    }),
  ).toThrow();
});
it("withholds the download when the receipt cannot be persisted", async () => {
  const store = {
    queryAuditEntries: jest
      .fn()
      .mockResolvedValue({ items: [row], hasMore: false, nextCursor: null }),
    recordAuditEntryIdempotently: jest.fn().mockRejectedValue(new Error("database unavailable")),
  };
  const service = new AuditService(store);
  await expect(
    service.exportPage(eventId, actorId, correlationId, { limit: 25 }),
  ).rejects.toThrow();
  expect(service.metrics.export_failures).toBe(1);
  expect(service.metrics.exports).toBe(0);
  expect(store.recordAuditEntryIdempotently).toHaveBeenCalledWith(
    expect.objectContaining({
      eventId,
      actorId,
      correlationId,
      action: "audit.exported",
      safeChangeJson: { format: "csv", rows: 1, hasMore: false },
    }),
  );
});
