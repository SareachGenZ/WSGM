import { Inject, Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  type CreateUserDto,
  type InternalAuthzSnapshot,
  type ListUsersQueryDto,
  normalizeEmailAddress,
  SelfDeactivationForbiddenError,
  toInternalAuthzSnapshot,
  toUserPreferenceView,
  toUserProfileView,
  type UpdatePreferencesDto,
  type UpdateProfileDto,
  UserDisabledError,
  UserNotFoundError,
  type UserPreferenceView,
  type UserProfileView,
} from "../../domain/users/user.entity.js";
import { USER_STORE_PORT, type UserStorePort } from "../../domain/users/user-store.port.js";

/**
 * Coordinates user profile lifecycle, preferences, and immediate authzVersion revocation bumps.
 */
@Injectable()
export class UserManagementService {
  private readonly logger = new Logger(UserManagementService.name);

  constructor(@Inject(USER_STORE_PORT) private readonly store: UserStorePort) {}

  async createUser(
    dto: CreateUserDto,
    correlationId: string = randomUUID(),
    actorUserId?: string,
  ): Promise<UserProfileView> {
    const now = new Date();
    const created = await this.store.createUserWithPreferences({
      emailNormalized: normalizeEmailAddress(dto.email),
      displayName: dto.displayName,
      phone: dto.phone ?? null,
      status: dto.status ?? "ACTIVE",
      locale: dto.locale,
      theme: dto.theme,
      timezone: dto.timezone,
      actorUserId,
      correlationId,
      now,
    });

    this.logger.log(
      `Created user profile ${JSON.stringify({
        userId: created.id,
        status: created.status,
        authzVersion: created.authzVersion,
        correlationId,
      })}`,
    );
    return toUserProfileView(created);
  }

  async listUsers(query: ListUsersQueryDto): Promise<{
    readonly items: readonly UserProfileView[];
    readonly nextCursor: { readonly createdAt: string; readonly id: string } | null;
    readonly hasMore: boolean;
  }> {
    const page = await this.store.listUsers({
      status: query.status,
      limit: query.limit,
      cursorCreatedAt: query.cursorCreatedAt ? new Date(query.cursorCreatedAt) : undefined,
      cursorId: query.cursorId,
    });
    return {
      items: page.items.map(toUserProfileView),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  }

  async getUserById(userId: string): Promise<UserProfileView> {
    const existing = await this.store.findById(userId);
    if (!existing) {
      throw new UserNotFoundError();
    }
    return toUserProfileView(existing);
  }

  async updateUserProfile(
    userId: string,
    dto: UpdateProfileDto,
    correlationId: string = randomUUID(),
    actorUserId?: string,
  ): Promise<UserProfileView> {
    const updated = await this.store.updateProfile({
      userId,
      displayName: dto.displayName,
      phone: dto.phone,
      expectedVersion: dto.expectedVersion,
      requireActive: false,
      actorUserId,
      correlationId,
      now: new Date(),
    });
    this.logger.log(
      `Updated user profile ${JSON.stringify({
        userId: updated.id,
        version: updated.version,
        correlationId,
      })}`,
    );
    return toUserProfileView(updated);
  }

  async activateUser(
    userId: string,
    expectedVersion: number,
    correlationId: string = randomUUID(),
    actorUserId?: string,
  ): Promise<UserProfileView> {
    const updated = await this.store.transitionStatus({
      userId,
      targetStatus: "ACTIVE",
      reason: null,
      expectedVersion,
      actorUserId,
      correlationId,
      now: new Date(),
    });
    this.logger.log(
      `Activated user ${JSON.stringify({
        userId: updated.id,
        status: updated.status,
        authzVersion: updated.authzVersion,
        version: updated.version,
        correlationId,
      })}`,
    );
    return toUserProfileView(updated);
  }

  async deactivateUser(
    userId: string,
    actorUserId: string,
    expectedVersion: number,
    reason: string,
    correlationId: string = randomUUID(),
  ): Promise<UserProfileView> {
    if (userId === actorUserId) {
      throw new SelfDeactivationForbiddenError();
    }
    const updated = await this.store.transitionStatus({
      userId,
      targetStatus: "DISABLED",
      reason,
      expectedVersion,
      actorUserId,
      correlationId,
      now: new Date(),
    });
    this.logger.log(
      `Deactivated user ${JSON.stringify({
        userId: updated.id,
        status: updated.status,
        authzVersion: updated.authzVersion,
        version: updated.version,
        correlationId,
      })}`,
    );
    return toUserProfileView(updated);
  }

  async getSelfProfile(userId: string): Promise<UserProfileView> {
    const existing = await this.store.findById(userId);
    if (!existing) {
      throw new UserNotFoundError();
    }
    if (existing.status === "DISABLED") {
      throw new UserDisabledError();
    }
    return toUserProfileView(existing);
  }

  async updateSelfProfile(
    userId: string,
    dto: UpdateProfileDto,
    correlationId: string = randomUUID(),
  ): Promise<UserProfileView> {
    const updated = await this.store.updateProfile({
      userId,
      displayName: dto.displayName,
      phone: dto.phone,
      expectedVersion: dto.expectedVersion,
      requireActive: true,
      actorUserId: userId,
      correlationId,
      now: new Date(),
    });
    return toUserProfileView(updated);
  }

  async getSelfPreferences(userId: string): Promise<UserPreferenceView> {
    const existing = await this.store.findById(userId);
    if (!existing) {
      throw new UserNotFoundError();
    }
    if (existing.status === "DISABLED") {
      throw new UserDisabledError();
    }
    if (!existing.preferences) {
      throw new UserNotFoundError();
    }
    return toUserPreferenceView(existing.preferences);
  }

  async updateSelfPreferences(
    userId: string,
    dto: UpdatePreferencesDto,
    correlationId: string = randomUUID(),
  ): Promise<UserPreferenceView> {
    const updated = await this.store.updatePreferences({
      userId,
      locale: dto.locale,
      theme: dto.theme,
      timezone: dto.timezone,
      expectedVersion: dto.expectedVersion,
      correlationId,
      now: new Date(),
    });
    return toUserPreferenceView(updated);
  }

  async lookupAuthzByEmail(email: string): Promise<InternalAuthzSnapshot | null> {
    const existing = await this.store.findByEmailNormalized(normalizeEmailAddress(email));
    return existing ? toInternalAuthzSnapshot(existing) : null;
  }

  async lookupAuthzByUserId(userId: string): Promise<InternalAuthzSnapshot | null> {
    const existing = await this.store.findById(userId);
    return existing ? toInternalAuthzSnapshot(existing) : null;
  }
}
