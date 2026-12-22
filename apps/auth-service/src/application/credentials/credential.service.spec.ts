import { Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  type CreateCredentialRecordInput,
  type CredentialStorePort,
  type DisableCredentialInput,
  type UpdatePasswordHashInput,
  type VerifyCredentialInput,
} from "../../domain/credentials/credential-store.port.js";
import {
  CredentialAlreadyExistsError,
  CredentialDisabledError,
  CredentialNotFoundError,
  type CredentialRecord,
  CredentialVersionConflictError,
  InvalidCurrentPasswordError,
} from "../../domain/credentials/credential.entity.js";
import { PasswordPolicyError } from "../../domain/credentials/password-policy.js";
import { Argon2PasswordHasher } from "../../infrastructure/credentials/argon2-password.hasher.js";
import { CredentialService } from "./credential.service.js";

class InMemoryCredentialStore implements CredentialStorePort {
  readonly records = new Map<string, CredentialRecord>();

  async findByUserId(userId: string): Promise<CredentialRecord | null> {
    return this.records.get(userId) ?? null;
  }

  async create(input: CreateCredentialRecordInput): Promise<CredentialRecord> {
    if (this.records.has(input.userId)) {
      throw new CredentialAlreadyExistsError(input.userId);
    }
    const now = new Date();
    const record: CredentialRecord = {
      id: randomUUID(),
      userId: input.userId,
      passwordHash: input.passwordHash,
      verifiedAt: input.verifiedAt ?? null,
      disabledAt: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.records.set(input.userId, record);
    return record;
  }

  async updatePasswordHash(input: UpdatePasswordHashInput): Promise<CredentialRecord> {
    const existing = this.records.get(input.userId);
    if (!existing) throw new CredentialNotFoundError(input.userId);
    if (existing.version !== input.expectedVersion) {
      throw new CredentialVersionConflictError(input.userId);
    }
    const updated: CredentialRecord = {
      ...existing,
      passwordHash: input.passwordHash,
      version: existing.version + 1,
      updatedAt: new Date(),
    };
    this.records.set(input.userId, updated);
    return updated;
  }

  async markVerified(input: VerifyCredentialInput): Promise<CredentialRecord> {
    const existing = this.records.get(input.userId);
    if (!existing) throw new CredentialNotFoundError(input.userId);
    if (existing.version !== input.expectedVersion) {
      throw new CredentialVersionConflictError(input.userId);
    }
    const updated: CredentialRecord = {
      ...existing,
      verifiedAt: input.verifiedAt,
      version: existing.version + 1,
      updatedAt: new Date(),
    };
    this.records.set(input.userId, updated);
    return updated;
  }

  async setDisabled(input: DisableCredentialInput): Promise<CredentialRecord> {
    const existing = this.records.get(input.userId);
    if (!existing) throw new CredentialNotFoundError(input.userId);
    if (existing.version !== input.expectedVersion) {
      throw new CredentialVersionConflictError(input.userId);
    }
    const updated: CredentialRecord = {
      ...existing,
      disabledAt: input.disabledAt,
      version: existing.version + 1,
      updatedAt: new Date(),
    };
    this.records.set(input.userId, updated);
    return updated;
  }
}

describe("CredentialService and Argon2PasswordHasher (WG-S2-01)", () => {
  it("hashes with ADR-002 Argon2id parameters, verifies matches, and never persists or logs plaintext secrets", async () => {
    const store = new InMemoryCredentialStore();
    const hasher = new Argon2PasswordHasher();
    const service = new CredentialService(store, hasher);

    const logMessages: string[] = [];
    const logSpy = jest.spyOn(Logger.prototype, "log").mockImplementation((message: unknown) => {
      logMessages.push(String(message));
    });

    try {
      const userId = randomUUID();
      const secret = "Correct-Horse-Battery-Staple-2026!";

      const summary = await service.provisionCredential({ userId, password: secret });
      expect(summary.userId).toBe(userId);
      expect(summary.version).toBe(1);
      expect(summary.isVerified).toBe(false);
      expect(summary.isDisabled).toBe(false);
      expect("passwordHash" in summary).toBe(false);
      expect("password" in summary).toBe(false);

      const stored = store.records.get(userId);
      expect(stored).toBeDefined();
      expect(stored?.passwordHash).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
      expect(stored?.passwordHash).not.toContain(secret);

      const secondUserId = randomUUID();
      await service.provisionCredential({ userId: secondUserId, password: secret });
      expect(store.records.get(secondUserId)?.passwordHash).not.toBe(stored?.passwordHash);

      const valid = await service.verifyPassword({ userId, password: secret });
      expect(valid).toEqual({
        authenticated: true,
        credential: expect.objectContaining({ userId, version: 1 }),
      });

      const invalid = await service.verifyPassword({ userId, password: "Wrong-Password-2026!" });
      expect(invalid).toEqual({ authenticated: false, reason: "INVALID_CREDENTIALS" });

      const missing = await service.verifyPassword({
        userId: randomUUID(),
        password: secret,
      });
      expect(missing).toEqual({ authenticated: false, reason: "INVALID_CREDENTIALS" });

      const serializedLogs = logMessages.join("\n");
      expect(serializedLogs).not.toContain(secret);
      expect(serializedLogs).not.toContain("$argon2id$");
    } finally {
      logSpy.mockRestore();
    }
  });

  it("enforces password policy bounds without echoing plaintext and rejects non-argon2id hashes", async () => {
    const store = new InMemoryCredentialStore();
    const hasher = new Argon2PasswordHasher();
    const service = new CredentialService(store, hasher);

    const shortSecret = "TooShort1!";
    await expect(
      service.provisionCredential({ userId: randomUUID(), password: shortSecret }),
    ).rejects.toThrow(PasswordPolicyError);

    try {
      await service.provisionCredential({ userId: randomUUID(), password: shortSecret });
    } catch (error) {
      expect(error instanceof Error ? error.message : "").not.toContain(shortSecret);
    }

    await expect(
      service.provisionCredential({ userId: randomUUID(), password: "a".repeat(129) }),
    ).rejects.toThrow(PasswordPolicyError);

    await expect(
      service.provisionCredential({ userId: randomUUID(), password: "            " }),
    ).rejects.toThrow(PasswordPolicyError);

    expect(await hasher.verify("$2b$12$abcdefghijklmnopqrstuv", "SomeValidLengthPassword1")).toBe(
      false,
    );
  });

  // Rotation, verification and rehash share one timeout across several real Argon2 operations.
  it("enforces disabled status, password rotation, optimistic concurrency, and legacy rehash", async () => {
    const store = new InMemoryCredentialStore();
    const hasher = new Argon2PasswordHasher();
    const service = new CredentialService(store, hasher);
    const userId = randomUUID();
    const initialSecret = "Wedding-Gift-Initial-2026!";
    const nextSecret = "Wedding-Gift-Rotated-2027!";

    const created = await service.provisionCredential({ userId, password: initialSecret });
    const verified = await service.markVerified(userId, created.version);
    expect(verified.isVerified).toBe(true);
    expect(verified.version).toBe(2);

    await expect(
      service.rotatePassword({
        userId,
        currentPassword: "Incorrect-Current-Password!",
        newPassword: nextSecret,
        expectedVersion: 2,
      }),
    ).rejects.toThrow(InvalidCurrentPasswordError);

    await expect(
      service.rotatePassword({
        userId,
        currentPassword: initialSecret,
        newPassword: nextSecret,
        expectedVersion: 1,
      }),
    ).rejects.toThrow(CredentialVersionConflictError);

    const rotated = await service.rotatePassword({
      userId,
      currentPassword: initialSecret,
      newPassword: nextSecret,
      expectedVersion: 2,
    });
    expect(rotated.version).toBe(3);

    expect(await service.verifyPassword({ userId, password: initialSecret })).toEqual({
      authenticated: false,
      reason: "INVALID_CREDENTIALS",
    });
    expect(await service.verifyPassword({ userId, password: nextSecret })).toMatchObject({
      authenticated: true,
    });

    const disabled = await service.setDisabled(userId, true, 3);
    expect(disabled.isDisabled).toBe(true);
    expect(disabled.version).toBe(4);

    expect(await service.verifyPassword({ userId, password: nextSecret })).toEqual({
      authenticated: false,
      reason: "CREDENTIAL_DISABLED",
    });
    await expect(
      service.rotatePassword({
        userId,
        currentPassword: nextSecret,
        newPassword: "Another-New-Password-2028!",
        expectedVersion: 4,
      }),
    ).rejects.toThrow(CredentialDisabledError);

    // Verify transparent rehash path when hasher signals parameters changed.
    const reenabled = await service.setDisabled(userId, false, 4);
    expect(reenabled.version).toBe(5);
    const rehashSpy = jest.spyOn(hasher, "needsRehash").mockReturnValueOnce(true);
    try {
      const rehashedResult = await service.verifyPassword({ userId, password: nextSecret });
      expect(rehashedResult).toEqual({
        authenticated: true,
        credential: expect.objectContaining({ version: 6 }),
      });
    } finally {
      rehashSpy.mockRestore();
    }
  }, 30_000);
});
