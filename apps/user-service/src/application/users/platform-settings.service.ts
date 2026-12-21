import { Inject, Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { CURRENCY_POLICY, FILE_AND_RETENTION_POLICY, DOMAIN_EVENT_TYPES } from "@wgms/contracts";
import {
  PLATFORM_SETTINGS_ID,
  UserVersionConflictError,
  type UpdatePreferencesDto,
} from "../../domain/users/user.entity.js";
import { UserPrismaService } from "../../infrastructure/persistence/prisma.service.js";

const where = { id: PLATFORM_SETTINGS_ID };
const select = { locale: true, theme: true, timezone: true, version: true } as const;
const policy = { currencies: CURRENCY_POLICY, ...FILE_AND_RETENTION_POLICY };

@Injectable()
export class PlatformSettingsService {
  constructor(@Inject(UserPrismaService) private readonly prisma: UserPrismaService) {}
  async read() {
    const defaults = await this.prisma
      .getClient()
      .platformSettings.findUniqueOrThrow({ where, select });
    return { ...defaults, policy };
  }
  async update(actorId: string, correlationId: string, input: UpdatePreferencesDto) {
    const { expectedVersion, ...changes } = input;
    return this.prisma.getClient().$transaction(async (tx) => {
      const updated = await tx.platformSettings.updateMany({
        where: { ...where, version: expectedVersion },
        data: { ...changes, version: { increment: 1 } },
      });
      if (updated.count !== 1) throw new UserVersionConflictError();
      const defaults = await tx.platformSettings.findUniqueOrThrow({ where, select });
      await tx.outboxEvent.create({
        data: {
          eventId: randomUUID(),
          aggregateId: where.id,
          aggregateVersion: defaults.version,
          eventType: DOMAIN_EVENT_TYPES.PLATFORM_SETTINGS_UPDATED,
          schemaVersion: 1,
          correlationId,
          occurredAt: new Date(),
          payloadJson: {
            actorId,
            resourceType: "PlatformSettings",
            safeChangeJson: { fields: Object.keys(changes).sort(), version: defaults.version },
          },
        },
      });
      return { ...defaults, policy };
    });
  }
}
