import { DOMAIN_EVENT_TYPES } from "@wgms/contracts";
import type { AuditEntryView } from "./audit-entry.entity.js";

const actions = new Set<string>([...Object.values(DOMAIN_EVENT_TYPES), "event.metadata_updated"]);
const resources = new Set([
  "Auth",
  "Session",
  "User",
  "UserPreference",
  "PlatformSettings",
  "NotificationPreference",
  "Rbac",
  "Role",
  "Permission",
  "Event",
  "WeddingEvent",
  "Gift",
  "Guest",
  "Invitation",
  "Collection",
  "Report",
  "File",
  "System",
  "AuditExport",
]);
const uuid = (value: string | null) =>
  value && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value) ? value : "";

// Never serialize arbitrary change JSON, untrusted text or spreadsheet formulas.
export function auditCsv(rows: readonly AuditEntryView[], scope: string | null) {
  const lines = [
    "occurredAt,id,eventId,actorId,action,resourceType,resourceId,correlationId,sourceEventId",
  ];
  for (const row of rows) {
    if (row.eventId !== scope) throw new Error("Audit scope mismatch");
    lines.push(
      [
        new Date(row.occurredAt).toISOString(),
        uuid(row.id),
        uuid(row.eventId),
        uuid(row.actorId),
        actions.has(row.action) ? row.action : "REDACTED",
        resources.has(row.resourceType) ? row.resourceType : "REDACTED",
        uuid(row.resourceId),
        uuid(row.correlationId),
        uuid(row.sourceEventId),
      ].join(","),
    );
  }
  return Buffer.from(lines.join("\r\n") + "\r\n", "utf8");
}
