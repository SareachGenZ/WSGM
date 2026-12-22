import { Inject, Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  UserAlreadyExistsError,
  PLATFORM_SETTINGS_ID,
  UserDisabledError,
  UserNotFoundError,
  type UserPreferenceRecord,
  type UserRecord,
  UserVersionConflictError,
} from "../../domain/users/user.entity.js";
import type {
  CreateUserRecordInput,
  ListUsersInput,
  ListUsersPage,
  TransitionUserStatusInput,
  UpdateUserPreferencesInput,
  UpdateUserProfileInput,
  UserStorePort,
} from "../../domain/users/user-store.port.js";
import { UserPrismaService } from "./prisma.service.js";

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/**
 * PostgreSQL/Prisma implementation of UserStorePort owned exclusively by user-service.
 * Increments authzVersion atomically on status transitions and writes outbox events inside transactions.
 */
@Injectable()
export class PrismaUserStore implements UserStorePort {
  constructor(@Inject(UserPrismaService) private readonly prisma: UserPrismaService) {}

  async findById(userId: string): Promise<UserRecord | null> {
    return this.prisma.getClient().user.findUnique({
      where: { id: userId },
      include: { preferences: true },
    });
  }

  async findByEmailNormalized(emailNormalized: string): Promise<UserRecord | null> {
    return this.prisma.getClient().user.findUnique({
      where: { emailNormalized },
      include: { preferences: true },
    });
  }

  async listUsers(input: ListUsersInput): Promise<ListUsersPage> {
    const client = this.prisma.getClient();
    const cursorFilter =
      input.cursorCreatedAt && input.cursorId
        ? {
            OR: [
              { createdAt: { lt: input.cursorCreatedAt } },
              {
                createdAt: input.cursorCreatedAt,
                id: { lt: input.cursorId },
              },
            ],
          }
        : undefined;

    const rows = await client.user.findMany({
      where: {
        ...(input.status ? { status: input.status } : {}),
        ...(cursorFilter ?? {}),
      },
      include: { preferences: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: input.limit + 1,
    });

    const hasMore = rows.length > input.limit;
    const items = hasMore ? rows.slice(0, input.limit) : rows;
    const last = items[items.length - 1];

    return {
      items,
      nextCursor: hasMore && last ? { createdAt: last.createdAt.toISOString(), id: last.id } : null,
      hasMore,
    };
  }

  async createUserWithPreferences(input: CreateUserRecordInput): Promise<UserRecord> {
    const client = this.prisma.getClient();
    const userId = randomUUID();

    try {
      return await client.$transaction(async (tx) => {
        const defaults = await tx.platformSettings.findUniqueOrThrow({
          where: { id: PLATFORM_SETTINGS_ID },
        });
        const created = await tx.user.create({
          data: {
            id: userId,
            emailNormalized: input.emailNormalized,
            displayName: input.displayName,
            phone: input.phone,
            status: input.status,
            authzVersion: 1,
            version: 1,
            preferences: {
              create: {
                id: randomUUID(),
                locale: input.locale ?? defaults.locale,
                theme: input.theme ?? defaults.theme,
                timezone: input.timezone ?? defaults.timezone,
                version: 1,
              },
            },
          },
          include: { preferences: true },
        });

        await tx.outboxEvent.create({
          data: {
            id: randomUUID(),
            eventId: randomUUID(),
            aggregateId: created.id,
            aggregateVersion: created.version,
            eventType: "user.created",
            schemaVersion: 1,
            eventIdScope: null,
            correlationId: input.correlationId,
            payloadJson: {
              userId: created.id,
              actorUserId: input.actorUserId ?? null,
              status: created.status,
              authzVersion: created.authzVersion,
              version: created.version,
            },
            occurredAt: input.now,
          },
        });

        return created;
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new UserAlreadyExistsError();
      }
      throw new Error("Failed to persist user profile");
    }
  }

  async updateProfile(input: UpdateUserProfileInput): Promise<UserRecord> {
    const client = this.prisma.getClient();
    return client.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { id: input.userId } });
      if (!existing) {
        throw new UserNotFoundError();
      }
      if (input.requireActive && existing.status === "DISABLED") {
        throw new UserDisabledError();
      }

      const updated = await tx.user.updateMany({
        where: {
          id: input.userId,
          version: input.expectedVersion,
          ...(input.requireActive ? { status: { not: "DISABLED" } } : {}),
        },
        data: {
          ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          version: { increment: 1 },
        },
      });

      if (updated.count !== 1) {
        throw new UserVersionConflictError();
      }

      const fresh = await tx.user.findUniqueOrThrow({
        where: { id: input.userId },
        include: { preferences: true },
      });

      await tx.outboxEvent.create({
        data: {
          id: randomUUID(),
          eventId: randomUUID(),
          aggregateId: fresh.id,
          aggregateVersion: fresh.version,
          eventType: "user.profile_updated",
          schemaVersion: 1,
          eventIdScope: null,
          correlationId: input.correlationId,
          payloadJson: {
            userId: fresh.id,
            actorUserId: input.actorUserId ?? fresh.id,
            status: fresh.status,
            authzVersion: fresh.authzVersion,
            version: fresh.version,
          },
          occurredAt: input.now,
        },
      });

      return fresh;
    });
  }

  async updatePreferences(input: UpdateUserPreferencesInput): Promise<UserPreferenceRecord> {
    const client = this.prisma.getClient();
    return client.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: input.userId },
        include: { preferences: true },
      });
      if (!user) {
        throw new UserNotFoundError();
      }
      if (user.status === "DISABLED") {
        throw new UserDisabledError();
      }
      if (!user.preferences) {
        throw new UserNotFoundError();
      }

      const updated = await tx.userPreference.updateMany({
        where: {
          userId: input.userId,
          version: input.expectedVersion,
        },
        data: {
          ...(input.locale !== undefined ? { locale: input.locale } : {}),
          ...(input.theme !== undefined ? { theme: input.theme } : {}),
          ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
          version: { increment: 1 },
        },
      });

      if (updated.count !== 1) {
        throw new UserVersionConflictError();
      }

      const freshPrefs = await tx.userPreference.findUniqueOrThrow({
        where: { userId: input.userId },
      });

      await tx.outboxEvent.create({
        data: {
          id: randomUUID(),
          eventId: randomUUID(),
          aggregateId: freshPrefs.userId,
          aggregateVersion: freshPrefs.version,
          eventType: "user.preferences_updated",
          schemaVersion: 1,
          eventIdScope: null,
          correlationId: input.correlationId,
          payloadJson: {
            userId: freshPrefs.userId,
            actorUserId: freshPrefs.userId,
            locale: freshPrefs.locale,
            theme: freshPrefs.theme,
            timezone: freshPrefs.timezone,
            version: freshPrefs.version,
          },
          occurredAt: input.now,
        },
      });

      return freshPrefs;
    });
  }

  async transitionStatus(input: TransitionUserStatusInput): Promise<UserRecord> {
    const client = this.prisma.getClient();
    return client.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { id: input.userId } });
      if (!existing) {
        throw new UserNotFoundError();
      }

      const updated = await tx.user.updateMany({
        where: {
          id: input.userId,
          version: input.expectedVersion,
        },
        data: {
          status: input.targetStatus,
          deactivatedAt: input.targetStatus === "DISABLED" ? input.now : null,
          deactivationReason: input.targetStatus === "DISABLED" ? input.reason : null,
          authzVersion: { increment: 1 },
          version: { increment: 1 },
        },
      });

      if (updated.count !== 1) {
        throw new UserVersionConflictError();
      }

      const fresh = await tx.user.findUniqueOrThrow({
        where: { id: input.userId },
        include: { preferences: true },
      });

      await tx.outboxEvent.create({
        data: {
          id: randomUUID(),
          eventId: randomUUID(),
          aggregateId: fresh.id,
          aggregateVersion: fresh.version,
          eventType: input.targetStatus === "DISABLED" ? "user.deactivated" : "user.activated",
          schemaVersion: 1,
          eventIdScope: null,
          correlationId: input.correlationId,
          payloadJson: {
            userId: fresh.id,
            actorUserId: input.actorUserId ?? null,
            status: fresh.status,
            authzVersion: fresh.authzVersion,
            version: fresh.version,
          },
          occurredAt: input.now,
        },
      });

      return fresh;
    });
  }
}
