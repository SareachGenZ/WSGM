import { Inject, Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { DOMAIN_EVENT_TYPES } from "@wgms/contracts";
import { auditCsv } from "../../domain/audit/export.js";
import {
  normalizeIncomingAuditEnvelope,
  type AuditLogQueryDto,
  type EventAuditQueryDto,
} from "../../domain/audit/audit-entry.entity.js";
import {
  AUDIT_STORE_PORT,
  type AuditEntryPage,
  type AuditStorePort,
  type RecordAuditOutcome,
} from "../../domain/audit/audit-store.port.js";

/**
 * Coordinates idempotent ingestion of redacted security/domain audit events
 * and scoped audit history queries.
 */
@Injectable()
export class AuditService {
  readonly metrics = {
    persisted: 0,
    duplicates: 0,
    ingest_failures: 0,
    exports: 0,
    export_failures: 0,
    dead_letters: 0,
    disconnects: 0,
    readiness_failures: 0,
  };
  subscribed = false;

  constructor(@Inject(AUDIT_STORE_PORT) private readonly store: AuditStorePort) {}

  async recordIncomingEvent(rawEnvelope: unknown): Promise<RecordAuditOutcome> {
    try {
      const outcome = await this.store.recordAuditEntryIdempotently(
        normalizeIncomingAuditEnvelope(rawEnvelope),
      );
      if (outcome.persisted) this.metrics.persisted++;
      if (outcome.duplicate) this.metrics.duplicates++;
      return outcome;
    } catch (error) {
      this.metrics.ingest_failures++;
      throw error;
    }
  }

  async exportPage(
    eventId: string | null,
    actorId: string,
    correlationId: string,
    query: EventAuditQueryDto,
  ) {
    try {
      const page =
        eventId === null
          ? await this.queryPlatformAuditLogs(query)
          : await this.queryEventAuditLogs(eventId, query);
      const bytes = auditCsv(page.items, eventId);
      const receipt = await this.store.recordAuditEntryIdempotently({
        sourceEventId: randomUUID(),
        eventId,
        actorId,
        correlationId,
        occurredAt: new Date(),
        action: DOMAIN_EVENT_TYPES.AUDIT_EXPORTED,
        resourceType: "AuditExport",
        resourceId: randomUUID(),
        safeChangeJson: { format: "csv", rows: page.items.length, hasMore: page.hasMore },
      });
      if (!receipt.persisted) throw new Error("Audit receipt unavailable");
      this.metrics.exports++;
      return { bytes, hasMore: page.hasMore };
    } catch (error) {
      this.metrics.export_failures++;
      throw error;
    }
  }

  async queryPlatformAuditLogs(query: AuditLogQueryDto): Promise<AuditEntryPage> {
    return this.store.queryAuditEntries({
      eventId: null,
      actorId: query.actorId,
      action: query.action,
      resourceType: query.resourceType,
      limit: query.limit,
      cursorOccurredAt: query.cursorOccurredAt ? new Date(query.cursorOccurredAt) : undefined,
      cursorId: query.cursorId,
    });
  }

  async queryEventAuditLogs(eventId: string, query: EventAuditQueryDto): Promise<AuditEntryPage> {
    return this.store.queryAuditEntries({
      eventId,
      resourceId: query.resourceId,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      actorId: query.actorId,
      action: query.action,
      resourceType: query.resourceType,
      limit: query.limit,
      cursorOccurredAt: query.cursorOccurredAt ? new Date(query.cursorOccurredAt) : undefined,
      cursorId: query.cursorId,
    });
  }
}
