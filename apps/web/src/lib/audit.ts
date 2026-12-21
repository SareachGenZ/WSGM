import { z } from "zod";
export type AuditSearch = Record<string, string | string[] | undefined>;
export const auditScope = z.union([z.literal("admin"), z.uuid().toLowerCase()]);
export const auditFilters = z
  .strictObject({
    action: z.string().trim().max(128).optional(),
    actorId: z.union([z.literal(""), z.uuid()]).optional(),
    cursorId: z.uuid().optional(),
    cursorOccurredAt: z.iso.datetime({ offset: true }).optional(),
  })
  .refine((f) => !!f.cursorId === !!f.cursorOccurredAt);
export function auditQuery(filters: z.infer<typeof auditFilters>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  return params;
}
export function auditPath(scope: string) {
  const value = auditScope.parse(scope);
  return (value === "admin" ? "admin" : "events/" + value) + "/audit-logs";
}
