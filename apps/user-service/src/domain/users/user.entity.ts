import { z } from "zod";

export const USER_STATUSES = ["INVITED", "ACTIVE", "DISABLED"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const USER_LOCALES = ["en", "km"] as const;
export type UserLocale = (typeof USER_LOCALES)[number];

export const USER_THEMES = ["light", "dark", "system"] as const;
export type UserTheme = (typeof USER_THEMES)[number];

export const DEFAULT_USER_TIMEZONE = "Asia/Phnom_Penh" as const;
export const PLATFORM_SETTINGS_ID = "9c332fa1-541c-4c00-b892-773c8b0f2358";

const PHONE_REGEX = /^\+?[0-9\s\-()]{7,24}$/;

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 31 || code === 127) return true;
  }
  return false;
}

export function isValidIanaTimezone(value: string): boolean {
  if (typeof value !== "string" || !/^[A-Za-z]/.test(value) || value.length > 64) {
    return false;
  }
  try {
    Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function normalizeEmailAddress(email: string): string {
  return email.trim().toLowerCase();
}

const displayNameSchema = z
  .string()
  .trim()
  .min(2)
  .max(120)
  .refine((val) => !hasControlCharacter(val), {
    message: "Display name must not contain control characters",
  });

const phoneSchema = z
  .string()
  .trim()
  .refine((val) => PHONE_REGEX.test(val), {
    message: "Phone number format is invalid",
  });

const timezoneSchema = z.string().trim().min(1).max(64).refine(isValidIanaTimezone, {
  message: "Timezone must be a valid IANA identifier",
});

export const createUserSchema = z
  .object({
    email: z.string().trim().email().max(320),
    displayName: displayNameSchema,
    phone: phoneSchema.nullable().optional(),
    status: z.enum(["INVITED", "ACTIVE"]).optional(),
    locale: z.enum(USER_LOCALES).optional(),
    theme: z.enum(USER_THEMES).optional(),
    timezone: timezoneSchema.optional(),
  })
  .strict();

export const updateProfileSchema = z
  .object({
    displayName: displayNameSchema.optional(),
    phone: phoneSchema.nullable().optional(),
    expectedVersion: z.number().int().positive(),
  })
  .strict()
  .refine((val) => val.displayName !== undefined || val.phone !== undefined, {
    message: "At least one profile field must be provided",
  });

export const updatePreferencesSchema = z
  .object({
    locale: z.enum(USER_LOCALES).optional(),
    theme: z.enum(USER_THEMES).optional(),
    timezone: timezoneSchema.optional(),
    expectedVersion: z.int().positive().max(2147483646),
  })
  .strict()
  .refine(
    (val) => val.locale !== undefined || val.theme !== undefined || val.timezone !== undefined,
    { message: "At least one preference field must be provided" },
  );

export const activateUserSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
  })
  .strict();

export const deactivateUserSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    reason: z
      .string()
      .trim()
      .min(3)
      .max(500)
      .refine((val) => !hasControlCharacter(val), {
        message: "Reason must not contain control characters",
      }),
  })
  .strict();

export const listUsersQuerySchema = z
  .object({
    status: z.enum(USER_STATUSES).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursorCreatedAt: z.string().datetime({ offset: true }).optional(),
    cursorId: z.string().uuid().optional(),
  })
  .strict()
  .refine(
    (q) =>
      (q.cursorCreatedAt === undefined && q.cursorId === undefined) ||
      (q.cursorCreatedAt !== undefined && q.cursorId !== undefined),
    { message: "cursorCreatedAt and cursorId must be provided together" },
  );

export type CreateUserDto = z.infer<typeof createUserSchema>;
export type UpdateProfileDto = z.infer<typeof updateProfileSchema>;
export type UpdatePreferencesDto = z.infer<typeof updatePreferencesSchema>;
export type ActivateUserDto = z.infer<typeof activateUserSchema>;
export type DeactivateUserDto = z.infer<typeof deactivateUserSchema>;
export type ListUsersQueryDto = z.infer<typeof listUsersQuerySchema>;

export interface UserPreferenceRecord {
  readonly id: string;
  readonly userId: string;
  readonly locale: string;
  readonly theme: string;
  readonly timezone: string;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface UserRecord {
  readonly id: string;
  readonly emailNormalized: string;
  readonly displayName: string;
  readonly phone: string | null;
  readonly status: UserStatus;
  readonly authzVersion: number;
  readonly version: number;
  readonly deactivatedAt: Date | null;
  readonly deactivationReason: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly preferences: UserPreferenceRecord | null;
}

export interface UserPreferenceView {
  readonly locale: string;
  readonly theme: string;
  readonly timezone: string;
  readonly version: number;
  readonly updatedAt: string;
}

export interface UserProfileView {
  readonly id: string;
  readonly emailNormalized: string;
  readonly displayName: string;
  readonly phone: string | null;
  readonly status: UserStatus;
  readonly authzVersion: number;
  readonly version: number;
  readonly deactivatedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly preferences: UserPreferenceView | null;
}

export interface InternalAuthzSnapshot {
  readonly userId: string;
  readonly emailNormalized: string;
  readonly status: UserStatus;
  readonly isActive: boolean;
  readonly authzVersion: number;
}

export class UserAlreadyExistsError extends Error {
  readonly code = "CONFLICT";

  constructor() {
    super("User with this email already exists");
    this.name = "UserAlreadyExistsError";
  }
}

export class UserNotFoundError extends Error {
  readonly code = "NOT_FOUND";

  constructor() {
    super("User not found");
    this.name = "UserNotFoundError";
  }
}

export class UserVersionConflictError extends Error {
  readonly code = "VERSION_CONFLICT";

  constructor() {
    super("Record has changed. Reload and review.");
    this.name = "UserVersionConflictError";
  }
}

export class UserDisabledError extends Error {
  readonly code = "UNAUTHENTICATED";

  constructor() {
    super("Account is disabled");
    this.name = "UserDisabledError";
  }
}

export class SelfDeactivationForbiddenError extends Error {
  readonly code = "VALIDATION_ERROR";

  constructor() {
    super("Administrators cannot deactivate their own active account");
    this.name = "SelfDeactivationForbiddenError";
  }
}

export function toUserPreferenceView(pref: UserPreferenceRecord): UserPreferenceView {
  return {
    locale: pref.locale,
    theme: pref.theme,
    timezone: pref.timezone,
    version: pref.version,
    updatedAt: pref.updatedAt.toISOString(),
  };
}

export function toUserProfileView(record: UserRecord): UserProfileView {
  return {
    id: record.id,
    emailNormalized: record.emailNormalized,
    displayName: record.displayName,
    phone: record.phone,
    status: record.status,
    authzVersion: record.authzVersion,
    version: record.version,
    deactivatedAt: record.deactivatedAt ? record.deactivatedAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    preferences: record.preferences ? toUserPreferenceView(record.preferences) : null,
  };
}

export function toInternalAuthzSnapshot(record: UserRecord): InternalAuthzSnapshot {
  return {
    userId: record.id,
    emailNormalized: record.emailNormalized,
    status: record.status,
    isActive: record.status === "ACTIVE",
    authzVersion: record.authzVersion,
  };
}
