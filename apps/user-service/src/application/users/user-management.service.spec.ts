import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { randomBytes, randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { parseServiceEnv, SERVICE_ENV_TOKEN, type ServiceEnv } from "../../config/env.js";
import {
  UserAlreadyExistsError,
  UserDisabledError,
  UserNotFoundError,
  type UserPreferenceRecord,
  type UserRecord,
  UserVersionConflictError,
} from "../../domain/users/user.entity.js";
import {
  type CreateUserRecordInput,
  type ListUsersInput,
  type ListUsersPage,
  type TransitionUserStatusInput,
  type UpdateUserPreferencesInput,
  type UpdateUserProfileInput,
  USER_STORE_PORT,
  type UserStorePort,
} from "../../domain/users/user-store.port.js";
import {
  InternalUsersController,
  MeController,
  UsersController,
} from "../../infrastructure/http/user.controllers.js";
import { RbacService } from "../rbac/rbac.service.js";
import { UserManagementService } from "./user-management.service.js";

class InMemoryUserStore implements UserStorePort {
  readonly users = new Map<string, UserRecord>();
  readonly outbox: Array<{ eventType: string; aggregateId: string; authzVersion: number }> = [];

  async findById(userId: string): Promise<UserRecord | null> {
    return this.users.get(userId) ?? null;
  }

  async findByEmailNormalized(emailNormalized: string): Promise<UserRecord | null> {
    for (const user of this.users.values()) {
      if (user.emailNormalized === emailNormalized) return user;
    }
    return null;
  }

  async listUsers(input: ListUsersInput): Promise<ListUsersPage> {
    const filtered = Array.from(this.users.values())
      .filter((u) => !input.status || u.status === input.status)
      .sort((a, b) => {
        const diff = b.createdAt.getTime() - a.createdAt.getTime();
        return diff !== 0 ? diff : b.id.localeCompare(a.id);
      });
    const items = filtered.slice(0, input.limit);
    const hasMore = filtered.length > input.limit;
    const last = items[items.length - 1];
    return {
      items,
      nextCursor: hasMore && last ? { createdAt: last.createdAt.toISOString(), id: last.id } : null,
      hasMore,
    };
  }

  async createUserWithPreferences(input: CreateUserRecordInput): Promise<UserRecord> {
    if (await this.findByEmailNormalized(input.emailNormalized)) {
      throw new UserAlreadyExistsError();
    }
    const id = randomUUID();
    const pref: UserPreferenceRecord = {
      id: randomUUID(),
      userId: id,
      locale: input.locale ?? "en",
      theme: input.theme ?? "system",
      timezone: input.timezone ?? "Asia/Phnom_Penh",
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
    };
    const record: UserRecord = {
      id,
      emailNormalized: input.emailNormalized,
      displayName: input.displayName,
      phone: input.phone,
      status: input.status,
      authzVersion: 1,
      version: 1,
      deactivatedAt: null,
      deactivationReason: null,
      createdAt: input.now,
      updatedAt: input.now,
      preferences: pref,
    };
    this.users.set(id, record);
    this.outbox.push({ eventType: "user.created", aggregateId: id, authzVersion: 1 });
    return record;
  }

  async updateProfile(input: UpdateUserProfileInput): Promise<UserRecord> {
    const existing = this.users.get(input.userId);
    if (!existing) throw new UserNotFoundError();
    if (input.requireActive && existing.status === "DISABLED") throw new UserDisabledError();
    if (existing.version !== input.expectedVersion) throw new UserVersionConflictError();

    const updated: UserRecord = {
      ...existing,
      displayName: input.displayName ?? existing.displayName,
      phone: input.phone !== undefined ? input.phone : existing.phone,
      version: existing.version + 1,
      updatedAt: input.now,
    };
    this.users.set(existing.id, updated);
    this.outbox.push({
      eventType: "user.profile_updated",
      aggregateId: updated.id,
      authzVersion: updated.authzVersion,
    });
    return updated;
  }

  async updatePreferences(input: UpdateUserPreferencesInput): Promise<UserPreferenceRecord> {
    const existing = this.users.get(input.userId);
    if (!existing || !existing.preferences) throw new UserNotFoundError();
    if (existing.status === "DISABLED") throw new UserDisabledError();
    if (existing.preferences.version !== input.expectedVersion) {
      throw new UserVersionConflictError();
    }

    const updatedPref: UserPreferenceRecord = {
      ...existing.preferences,
      locale: input.locale ?? existing.preferences.locale,
      theme: input.theme ?? existing.preferences.theme,
      timezone: input.timezone ?? existing.preferences.timezone,
      version: existing.preferences.version + 1,
      updatedAt: input.now,
    };
    this.users.set(existing.id, { ...existing, preferences: updatedPref });
    return updatedPref;
  }

  async transitionStatus(input: TransitionUserStatusInput): Promise<UserRecord> {
    const existing = this.users.get(input.userId);
    if (!existing) throw new UserNotFoundError();
    if (existing.version !== input.expectedVersion) throw new UserVersionConflictError();

    const updated: UserRecord = {
      ...existing,
      status: input.targetStatus,
      deactivatedAt: input.targetStatus === "DISABLED" ? input.now : null,
      deactivationReason: input.targetStatus === "DISABLED" ? input.reason : null,
      authzVersion: existing.authzVersion + 1,
      version: existing.version + 1,
      updatedAt: input.now,
    };
    this.users.set(existing.id, updated);
    this.outbox.push({
      eventType: input.targetStatus === "DISABLED" ? "user.deactivated" : "user.activated",
      aggregateId: updated.id,
      authzVersion: updated.authzVersion,
    });
    return updated;
  }
}

describe("UserManagementService and HTTP Lifecycle (WG-S2-04)", () => {
  it("validates profiles/preferences, enforces authorization & optimistic locking, and revokes disabled users immediately", async () => {
    const internalToken = randomBytes(32).toString("hex");
    const env: ServiceEnv = parseServiceEnv({
      NODE_ENV: "test",
      INTERNAL_SERVICE_TOKEN: internalToken,
    });
    const store = new InMemoryUserStore();
    const service = new UserManagementService(store);

    const logSpy = jest.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);

    const adminActorId = randomUUID();
    const unauthorizedActorId = randomUUID();
    const rbacStub = {
      async getEffectivePermissions(userId: string) {
        if (userId === adminActorId) {
          return {
            userId,
            isActive: true,
            authzVersion: 1,
            platformPermissions: ["users.manage"],
            eventPermissions: [],
            hasEventAccess: false,
          };
        }
        return {
          userId,
          isActive: true,
          authzVersion: 1,
          platformPermissions: ["roles.read"],
          eventPermissions: [],
          hasEventAccess: false,
        };
      },
    };

    const app = await NestFactory.create(
      {
        module: class TestUserHttpModule {},
        controllers: [MeController, UsersController, InternalUsersController],
        providers: [
          { provide: SERVICE_ENV_TOKEN, useValue: env },
          { provide: USER_STORE_PORT, useValue: store },
          { provide: UserManagementService, useValue: service },
          { provide: RbacService, useValue: rbacStub },
          MeController,
          UsersController,
          InternalUsersController,
        ],
      },
      { logger: false },
    );
    await app.listen(0, "127.0.0.1");
    const port = (app.getHttpServer().address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const adminHeaders = {
      authorization: `Bearer ${internalToken}`,
      "x-actor-id": adminActorId,
      "content-type": "application/json",
    };

    try {
      // 1. Deny unauthenticated and header-spoofed permission calls by default.
      const unauthUsers = await fetch(`${baseUrl}/users`);
      expect(unauthUsers.status).toBe(401);

      const spoofedUsers = await fetch(`${baseUrl}/users`, {
        headers: {
          authorization: `Bearer ${internalToken}`,
          "x-actor-id": unauthorizedActorId,
          "x-actor-permissions": "users.manage",
        },
      });
      expect(spoofedUsers.status).toBe(403);

      const hiddenInternal = await fetch(`${baseUrl}/internal/users/by-email?email=a@b.test`);
      expect(hiddenInternal.status).toBe(404);

      // 2. Reject invalid profile fields (timezone, phone, unexpected field, short name).
      const badTzRes = await fetch(`${baseUrl}/users`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          email: "staff@example.test",
          displayName: "Sokha Chan",
          timezone: "Invalid/MarsZone",
        }),
      });
      expect(badTzRes.status).toBe(422);

      const extraFieldRes = await fetch(`${baseUrl}/users`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          email: "staff@example.test",
          displayName: "Sokha Chan",
          isAdminOverride: true,
        }),
      });
      expect(extraFieldRes.status).toBe(422);

      // 3. Create valid user with defaults (Asia/Phnom_Penh, en, system).
      const createRes = await fetch(`${baseUrl}/users`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          email: "  Staff.Collector@Example.Test ",
          displayName: "Dara Sok",
          phone: "+855 12 345 678",
        }),
      });
      expect(createRes.status).toBe(201);
      const createdJson = (await createRes.json()) as {
        data: {
          id: string;
          emailNormalized: string;
          status: string;
          authzVersion: number;
          version: number;
          preferences: { timezone: string; locale: string; version: number };
        };
      };
      const userId = createdJson.data.id;
      expect(createdJson.data.emailNormalized).toBe("staff.collector@example.test");
      expect(createdJson.data.status).toBe("ACTIVE");
      expect(createdJson.data.authzVersion).toBe(1);
      expect(createdJson.data.preferences.timezone).toBe("Asia/Phnom_Penh");

      // Duplicate email fails with 409 CONFLICT.
      const dupRes = await fetch(`${baseUrl}/users`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          email: "staff.collector@example.test",
          displayName: "Duplicate Name",
        }),
      });
      expect(dupRes.status).toBe(409);

      // 4. Self /me and /me/preferences work for active user with version checks.
      const selfHeaders = {
        authorization: `Bearer ${internalToken}`,
        "x-actor-id": userId,
        "content-type": "application/json",
      };
      const meRes = await fetch(`${baseUrl}/me`, { headers: selfHeaders });
      expect(meRes.status).toBe(200);

      const updatePrefRes = await fetch(`${baseUrl}/me/preferences`, {
        method: "PATCH",
        headers: selfHeaders,
        body: JSON.stringify({ locale: "km", theme: "dark", expectedVersion: 1 }),
      });
      expect(updatePrefRes.status).toBe(200);

      const stalePrefRes = await fetch(`${baseUrl}/me/preferences`, {
        method: "PATCH",
        headers: selfHeaders,
        body: JSON.stringify({ locale: "en", expectedVersion: 1 }),
      });
      expect(stalePrefRes.status).toBe(409);

      // 5. Prevent admin self-deactivation.
      const selfDeactivateRes = await fetch(`${baseUrl}/users/${adminActorId}/deactivate`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({ expectedVersion: 1, reason: "Accidental self lock" }),
      });
      expect(selfDeactivateRes.status).toBe(422);

      // 6. Deactivate target user -> increments authzVersion and immediately denies /me & internal lookup reflects inactive.
      const deactivateRes = await fetch(`${baseUrl}/users/${userId}/deactivate`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({ expectedVersion: 1, reason: "Event assignment completed" }),
      });
      expect(deactivateRes.status).toBe(200);
      const deactivatedJson = (await deactivateRes.json()) as {
        data: { status: string; authzVersion: number; version: number };
      };
      expect(deactivatedJson.data.status).toBe("DISABLED");
      expect(deactivatedJson.data.authzVersion).toBe(2);
      expect(deactivatedJson.data.version).toBe(2);

      // Disabled user loses access to /me and /me/preferences immediately.
      const disabledMe = await fetch(`${baseUrl}/me`, { headers: selfHeaders });
      expect(disabledMe.status).toBe(401);

      const disabledPrefs = await fetch(`${baseUrl}/me/preferences`, { headers: selfHeaders });
      expect(disabledPrefs.status).toBe(401);

      // Internal snapshot exposes isActive: false and incremented authzVersion: 2 for auth-service.
      const internalAuthz = await fetch(`${baseUrl}/internal/users/${userId}/authz`, {
        headers: { authorization: `Bearer ${internalToken}` },
      });
      expect(internalAuthz.status).toBe(200);
      expect(((await internalAuthz.json()) as { data: unknown }).data).toMatchObject({
        userId,
        status: "DISABLED",
        isActive: false,
        authzVersion: 2,
      });

      // 7. Reactivating restores access and bumps authzVersion again.
      const activateRes = await fetch(`${baseUrl}/users/${userId}/activate`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({ expectedVersion: 2 }),
      });
      expect(activateRes.status).toBe(200);
      expect(((await activateRes.json()) as { data: unknown }).data).toMatchObject({
        status: "ACTIVE",
        authzVersion: 3,
        version: 3,
      });

      const restoredMe = await fetch(`${baseUrl}/me`, { headers: selfHeaders });
      expect(restoredMe.status).toBe(200);
      expect(store.outbox.map((e) => e.eventType)).toEqual([
        "user.created",
        "user.deactivated",
        "user.activated",
      ]);
    } finally {
      await app.close();
      logSpy.mockRestore();
    }
  });
});
