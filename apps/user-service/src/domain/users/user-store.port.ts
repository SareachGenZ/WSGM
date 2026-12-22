import type { UserPreferenceRecord, UserRecord, UserStatus } from "./user.entity.js";

export const USER_STORE_PORT = Symbol("USER_STORE_PORT");

export interface CreateUserRecordInput {
  readonly emailNormalized: string;
  readonly displayName: string;
  readonly phone: string | null;
  readonly status: "INVITED" | "ACTIVE";
  readonly locale?: string;
  readonly theme?: string;
  readonly timezone?: string;
  readonly actorUserId?: string;
  readonly correlationId: string;
  readonly now: Date;
}

export interface ListUsersInput {
  readonly status?: UserStatus;
  readonly limit: number;
  readonly cursorCreatedAt?: Date;
  readonly cursorId?: string;
}

export interface ListUsersPage {
  readonly items: readonly UserRecord[];
  readonly nextCursor: { readonly createdAt: string; readonly id: string } | null;
  readonly hasMore: boolean;
}

export interface UpdateUserProfileInput {
  readonly userId: string;
  readonly displayName?: string;
  readonly phone?: string | null;
  readonly expectedVersion: number;
  readonly requireActive: boolean;
  readonly actorUserId?: string;
  readonly correlationId: string;
  readonly now: Date;
}

export interface UpdateUserPreferencesInput {
  readonly userId: string;
  readonly locale?: string;
  readonly theme?: string;
  readonly timezone?: string;
  readonly expectedVersion: number;
  readonly actorUserId?: string;
  readonly correlationId: string;
  readonly now: Date;
}

export interface TransitionUserStatusInput {
  readonly userId: string;
  readonly targetStatus: "ACTIVE" | "DISABLED";
  readonly reason: string | null;
  readonly expectedVersion: number;
  readonly actorUserId?: string;
  readonly correlationId: string;
  readonly now: Date;
}

export interface UserStorePort {
  findById(userId: string): Promise<UserRecord | null>;
  findByEmailNormalized(emailNormalized: string): Promise<UserRecord | null>;
  listUsers(input: ListUsersInput): Promise<ListUsersPage>;
  createUserWithPreferences(input: CreateUserRecordInput): Promise<UserRecord>;
  updateProfile(input: UpdateUserProfileInput): Promise<UserRecord>;
  updatePreferences(input: UpdateUserPreferencesInput): Promise<UserPreferenceRecord>;
  transitionStatus(input: TransitionUserStatusInput): Promise<UserRecord>;
}
