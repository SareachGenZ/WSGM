import { randomUUID } from "node:crypto";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { assertSameOriginMutation, CsrfOriginError } from "@/lib/auth/security";
import { parseWebServerEnv } from "@/lib/env";
import { auditScope, auditPath, auditQuery, auditFilters } from "@/lib/audit";

export async function POST(request: Request) {
  const correlationId = randomUUID();
  const headers = {
    "cache-control": "private, no-store",
    "x-correlation-id": correlationId,
    "x-content-type-options": "nosniff",
  };
  const fail = (status: number) =>
    new Response("Audit download unavailable. Return to the history page and check your access.", {
      status,
      headers,
    });
  try {
    const env = parseWebServerEnv();
    assertSameOriginMutation(request, env);
    const session = await getVerifiedBffSession();
    if (session.status !== "authenticated")
      return fail(session.status === "unavailable" ? 503 : 401);
    if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))
      return fail(400);
    const form = await request.formData();
    if (form.get("partition") !== session.cachePartition) return fail(409);
    const scope = auditScope.safeParse(form.get("scope"));
    const raw = form.get("filters");
    if (!scope.success || typeof raw !== "string" || raw.length > 2048) return fail(400);
    if (scope.data === "admin" && !session.platformPermissions.includes("audit.read.platform"))
      return fail(403);
    const filters = auditFilters.safeParse(Object.fromEntries(new URLSearchParams(raw)));
    if (!filters.success) return fail(400);
    const params = auditQuery(filters.data);
    params.set("format", "csv");
    const url = new URL("/api/v1/" + auditPath(scope.data), env.API_GATEWAY_URL);
    url.search = params.toString();
    const response = await fetch(url, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
      headers: {
        authorization: "Bearer " + session.accessToken,
        "x-correlation-id": correlationId,
      },
    });
    if (!response.ok)
      return fail([400, 401, 403, 404, 429].includes(response.status) ? response.status : 503);
    if (
      !response.headers.get("content-type")?.startsWith("text/csv") ||
      response.headers.get("x-correlation-id") !== correlationId
    )
      return fail(503);
    return new Response(response.body, {
      headers: {
        ...headers,
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="audit-page.csv"',
      },
    });
  } catch (error) {
    return fail(error instanceof CsrfOriginError ? 403 : 503);
  }
}
