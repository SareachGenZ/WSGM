import { z } from "zod";

const serviceEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4008),
  SERVICE_NAME: z.string().min(1).default("reporting-service"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug"]).default("info"),
  DATABASE_URL: z.string().url().optional(),
  INTERNAL_SERVICE_TOKEN: z.string().min(32).optional(),
  REPORTING_MONITOR_TOKEN: z.string().min(32).optional(),
  USER_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  EVENT_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  GUEST_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  GIFT_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  FILE_SERVICE_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
  REPORT_FILE_TOKEN: z.string().min(32).optional(),
  BROKER_URL: z.url({ protocol: /^amqps?$/ }).optional(),
  AUDIT_SERVICE_QUEUE: z.string().min(1).default("wgms.audit.events"),
});

export type ServiceEnv = z.infer<typeof serviceEnvSchema>;

export const SERVICE_ENV_TOKEN = Symbol("SERVICE_ENV_TOKEN");

/**
 * Validates startup environment variables for reporting-service without exposing secrets.
 */
export function parseServiceEnv(
  rawEnv: Record<string, string | undefined> = process.env,
): ServiceEnv {
  const parsed = serviceEnvSchema.safeParse({
    NODE_ENV: rawEnv.NODE_ENV,
    HOST: rawEnv.HOST,
    PORT: rawEnv.PORT,
    SERVICE_NAME: rawEnv.SERVICE_NAME,
    LOG_LEVEL: rawEnv.LOG_LEVEL,
    DATABASE_URL: rawEnv.DATABASE_URL ?? rawEnv.REPORTING_DATABASE_URL,
    INTERNAL_SERVICE_TOKEN: rawEnv.INTERNAL_SERVICE_TOKEN || undefined,
    REPORTING_MONITOR_TOKEN: rawEnv.REPORTING_MONITOR_TOKEN || undefined,
    USER_SERVICE_ORIGIN: rawEnv.USER_SERVICE_ORIGIN || undefined,
    EVENT_SERVICE_ORIGIN: rawEnv.EVENT_SERVICE_ORIGIN || undefined,
    GUEST_SERVICE_ORIGIN: rawEnv.GUEST_SERVICE_ORIGIN || undefined,
    GIFT_SERVICE_ORIGIN: rawEnv.GIFT_SERVICE_ORIGIN || undefined,
    FILE_SERVICE_ORIGIN: rawEnv.FILE_SERVICE_ORIGIN || undefined,
    REPORT_FILE_TOKEN: rawEnv.REPORT_FILE_TOKEN || undefined,
    BROKER_URL: rawEnv.BROKER_URL || undefined,
    AUDIT_SERVICE_QUEUE: rawEnv.AUDIT_SERVICE_QUEUE,
  });
  if (!parsed.success) {
    throw new Error("Invalid environment configuration for reporting-service");
  }
  if (parsed.data.NODE_ENV === "production" && !parsed.data.DATABASE_URL) {
    throw new Error("DATABASE_URL is required in production for reporting-service");
  }
  const env = parsed.data;
  if (
    env.REPORTING_MONITOR_TOKEN &&
    [env.INTERNAL_SERVICE_TOKEN, env.REPORT_FILE_TOKEN].includes(env.REPORTING_MONITOR_TOKEN)
  )
    throw new Error("Use a dedicated Reporting monitoring token");
  if (
    env.REPORT_FILE_TOKEN &&
    (!env.FILE_SERVICE_ORIGIN || env.REPORT_FILE_TOKEN === env.INTERNAL_SERVICE_TOKEN)
  )
    throw new Error("Use a dedicated report file token and private File origin");
  return env;
}
