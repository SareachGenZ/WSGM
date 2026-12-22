import {
  Body,
  Controller,
  Header,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
  ConflictException,
  BadRequestException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { verifyInternalServiceBearer } from "@wgms/authz";
import { z } from "zod";
import { Invitations, Failure } from "./invitations.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";

const identity = { id: z.uuid(), leaseId: z.uuid() };
const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("claim") }),
  z.strictObject({
    ...identity,
    action: z.literal("pin"),
    hash: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  z.strictObject({ ...identity, action: z.literal("sent"), providerId: z.uuid() }),
  z.strictObject({ ...identity, action: z.literal("delivered") }),
  z.strictObject({ ...identity, action: z.literal("pending") }),
  z.strictObject({
    ...identity,
    action: z.literal("failure"),
    code: z.enum([
      "INELIGIBLE",
      "EXPIRED",
      "DEPENDENCY",
      "PROVIDER",
      "CHANGED",
      "INTERRUPTED",
      "BOUNCED",
    ]),
    delayMs: z.int().min(60000).max(86400000).nullable(),
  }),
]);

@Controller("internal/invitation-delivery")
export class DispatchController {
  constructor(
    @Inject(Invitations) private readonly service: Invitations,
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
  ) {}
  @Post()
  @HttpCode(200)
  @Header("cache-control", "no-store")
  async handle(@Headers("authorization") bearer: string | undefined, @Body() body: unknown) {
    if (
      this.env.INVITATION_EMAIL_ENABLED !== "true" ||
      !verifyInternalServiceBearer(bearer, this.env.INVITATION_DELIVERY_TOKEN)
    )
      throw new NotFoundException();
    const input = command.safeParse(body).data;
    if (!input) throw new BadRequestException();
    const db = this.service.db;
    const now = new Date();
    if (input.action === "claim") {
      const due = {
        nextAttemptAt: { lte: now },
        OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }],
      };
      const row = await db.invitationDelivery.findFirst({
        where: { ...due, status: { in: ["QUEUED", "SENT"] } },
        orderBy: [{ nextAttemptAt: "asc" }, { id: "asc" }],
        include: {
          invitation: {
            select: {
              guestId: true,
              expiresAt: true,
              revokedAt: true,
              deliverySummaryStatus: true,
              deliveries: { orderBy: { attempt: "desc" }, take: 1, select: { id: true } },
            },
          },
        },
      });
      if (!row) return { data: null };
      const inv = row.invitation;
      const match = { ...due, id: row.id, status: row.status };
      if (
        inv.revokedAt ||
        inv.deliverySummaryStatus !== row.status ||
        inv.deliveries[0]?.id !== row.id ||
        !row.actorId ||
        !row.guestVersion ||
        !row.correlationId
      ) {
        await db.invitationDelivery.updateMany({ where: match, data: { nextAttemptAt: null } });
        return { data: null };
      }
      const leaseId = randomUUID();
      const claimed = await db.invitationDelivery.updateMany({
        where: match,
        data: {
          leaseId,
          leaseUntil: new Date(now.getTime() + 60000),
          ...(row.status === "QUEUED" && row.tries < 6 ? { tries: { increment: 1 } } : {}),
        },
      });
      if (!claimed.count) return { data: null };
      return {
        data: {
          id: row.id,
          leaseId,
          actorId: row.actorId,
          correlationId: row.correlationId,
          eventId: row.eventId,
          guestId: inv.guestId,
          guestVersion: row.guestVersion,
          expiresAt: inv.expiresAt,
          createdAt: row.createdAt,
          providerId: row.providerMessageId,
          attempt: row.tries + 1,
          payloadHash: row.payloadHash,
        },
      };
    }
    const where = { id: input.id, leaseId: input.leaseId, leaseUntil: { gt: now } };
    const row = await db.invitationDelivery.findFirst({ where });
    if (!row?.actorId || !row.correlationId) throw new ConflictException();
    const release = { leaseUntil: null, leaseId: null };
    if (input.action === "pin") {
      const pinned = await db.invitationDelivery.updateMany({
        where: {
          ...where,
          status: "QUEUED",
          OR: [{ payloadHash: null }, { payloadHash: input.hash }],
          invitation: {
            revokedAt: null,
            deliverySummaryStatus: "QUEUED",
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
        },
        data: { payloadHash: input.hash },
      });
      if (!pinned.count) throw new ConflictException();
      return { ok: true };
    }
    if (
      input.action === "pending" ||
      (input.action === "failure" && input.delayMs !== null && row.tries < 6)
    ) {
      const pending = input.action === "pending";
      const ageHours = (now.getTime() - row.createdAt.getTime()) / 3600000;
      const pollMinutes = ageHours < 1 ? 1 : ageHours < 24 ? 15 : 60;
      const next =
        pending && ageHours >= 168
          ? null
          : new Date(now.getTime() + (pending ? pollMinutes * 60000 : (input.delayMs ?? 60000)));
      const result = await db.invitationDelivery.updateMany({
        where: { ...where, status: pending ? "SENT" : "QUEUED" },
        data: { ...release, nextAttemptAt: next, failureCode: pending ? null : input.code },
      });
      if (!result.count) throw new ConflictException();
      return { ok: true };
    }
    if (input.action === "sent" && !row.payloadHash) throw new ConflictException();
    try {
      await this.service.recordDelivery(
        { eventId: row.eventId, actorId: row.actorId, correlationId: row.correlationId },
        row.invitationId,
        row.id,
        input.action === "sent" ? "SENT" : input.action === "delivered" ? "DELIVERED" : "FAILED",
        input.action === "sent" ? input.providerId : undefined,
        {
          leaseId: input.leaseId,
          failureCode: input.action === "failure" ? input.code : undefined,
        },
      );
    } catch (error) {
      if (error instanceof Failure) throw new ConflictException();
      throw error;
    }
    return { ok: true };
  }
}
