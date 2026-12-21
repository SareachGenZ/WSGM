import { randomUUID } from "node:crypto";
import { WgmsApiError } from "@wgms/api-client";
import { z } from "zod";
import { accountGateway } from "@/lib/account/gateway";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { assertSameOriginMutation, CsrfOriginError } from "@/lib/auth/security";
import { parseWebServerEnv } from "@/lib/env";

const intent = z.strictObject({
  ownerType: z.enum(["EVENT", "GIFT"]),
  ownerId: z.uuid(),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  sizeBytes: z.int().positive().max(10485760),
  checksum: z.string().regex(/^[a-f0-9]{64}$/),
});

export async function POST(
  req: Request,
  ctx: { params: Promise<{ eventId: string; command: string }> },
) {
  const { eventId, command } = await ctx.params;
  const reply = (status: number, data?: unknown) =>
    Response.json(data ?? { error: "Image unavailable" }, {
      status,
      headers: { "Cache-Control": "private, no-store" },
    });
  const create = command === "upload-intents";
  if (
    !z.uuid().safeParse(eventId).success ||
    (!create &&
      !["gallery", "cover", "preview"].includes(command) &&
      !z.uuid().safeParse(command).success)
  )
    return reply(404);
  try {
    assertSameOriginMutation(req, parseWebServerEnv());
    const session = await getVerifiedBffSession();
    if (session.status !== "authenticated")
      return reply(session.status === "unavailable" ? 503 : 401);
    if (req.headers.get("x-wgms-partition") !== session.cachePartition) return reply(403);
    const base = "/api/v1/events/" + eventId;
    const client = accountGateway(session.accessToken);
    const opts = { signal: req.signal, correlationId: randomUUID() };
    if (command === "gallery") {
      const input = z
        .strictObject({ after: z.uuid().optional() })
        .safeParse(await req.json().catch(() => null)).data;
      if (!input) return reply(400);
      const { data } = await client.request<{
        data: { eventId: string; images: { eventId: string; id: string }[] };
      }>(base + "/files/images" + (input.after ? "?after=" + input.after : ""), opts);
      if (data.eventId !== eventId || data.images.some((i) => i.eventId !== eventId))
        return reply(404);
      return reply(200, data);
    }
    if (command === "cover") {
      const input = z
        .strictObject({ expectedVersion: z.int().positive(), coverImage: z.uuid().nullable() })
        .safeParse(await req.json().catch(() => null)).data;
      if (!input) return reply(422);
      const { data } = await client.request<{ data: { id: string; version: number } }>(base, {
        ...opts,
        method: "PATCH",
        body: JSON.stringify(input),
      });
      return data.id === eventId ? reply(200, { version: data.version }) : reply(404);
    }
    if (command === "preview") {
      const input = z
        .strictObject({ id: z.uuid() })
        .safeParse(await req.json().catch(() => null)).data;
      if (!input) return reply(400);
      const path = base + "/files/" + input.id;
      const { data } = await client.request<{ data: { downloadUrl: string } }>(path + "/download", {
        ...opts,
        method: "POST",
        body: "{}",
      });
      if (!data.downloadUrl.startsWith(path + "/content?")) return reply(404);
      const res = await fetch(new URL(data.downloadUrl, parseWebServerEnv().API_GATEWAY_URL), {
        headers: {
          authorization: "Bearer " + session.accessToken,
          "x-correlation-id": opts.correlationId,
        },
        cache: "no-store",
        redirect: "error",
        signal: req.signal,
      });
      const type = res.headers.get("content-type")?.split(";")[0];
      if (!res.ok || !type || !["image/jpeg", "image/png", "image/webp"].includes(type))
        return reply(404);
      return new Response(res.body, {
        headers: {
          "Content-Type": type,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-store",
        },
      });
    }
    const key = z.uuid().safeParse(req.headers.get("idempotency-key")).data;
    if (!key) return reply(400);
    const raw = await req.json().catch(() => null);
    const body = create ? intent.safeParse(raw).data : z.strictObject({}).safeParse(raw).data;
    if (!body || ("ownerType" in body && body.ownerType === "EVENT" && body.ownerId !== eventId))
      return reply(422);
    const { data } = await accountGateway(session.accessToken).request<{ data: unknown }>(
      "/api/v1/events/" + eventId + "/files/" + (create ? command : command + "/complete"),
      {
        method: "POST",
        body: JSON.stringify(body),
        idempotencyKey: key,
        correlationId: randomUUID(),
        signal: req.signal,
      },
    );
    return reply(create ? 201 : 200, { data });
  } catch (error) {
    if (error instanceof CsrfOriginError) return reply(403);
    return reply(
      error instanceof WgmsApiError &&
        [400, 401, 403, 404, 409, 410, 422, 429].includes(error.status)
        ? error.status
        : 503,
    );
  }
}
