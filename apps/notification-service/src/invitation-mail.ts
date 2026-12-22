import { createHash } from "node:crypto";
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleInit,
  type OnModuleDestroy,
} from "@nestjs/common";
import { fetchAuthoritativePermissions } from "@wgms/authz";
import { z } from "zod";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { Inbox } from "./inbox.js";
import { nextRetry, sendResend } from "./delivery.js";

const claim = z.object({
  id: z.uuid(),
  leaseId: z.uuid(),
  actorId: z.uuid(),
  correlationId: z.uuid(),
  eventId: z.uuid(),
  guestId: z.uuid(),
  guestVersion: z.int().positive(),
  expiresAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  providerId: z.uuid().nullable(),
  attempt: z.int().positive(),
  payloadHash: z.string().nullable(),
});
type Job = z.infer<typeof claim>;
const guest = z.object({
  id: z.uuid(),
  eventId: z.uuid(),
  version: z.int(),
  archivedAt: z.null(),
  email: z.email(),
});
const wedding = z.object({
  id: z.uuid(),
  status: z.enum(["DRAFT", "UPCOMING", "ACTIVE", "COMPLETED"]),
  title: z.string().min(1),
  startsAt: z.iso.datetime(),
  timezone: z.string(),
  venue: z.string().nullable(),
});
export function invitationMessage(from: string, to: string, event: z.infer<typeof wedding>) {
  const date = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: event.timezone,
  }).format(new Date(event.startsAt));
  const lines = [
    "You are invited to " + event.title + ".",
    date + " (" + event.timezone + ")",
    event.venue,
    "Please contact your host to confirm attendance.",
  ];
  return JSON.stringify({
    from,
    to: [to],
    subject: "Wedding invitation",
    text: lines.filter(Boolean).join("\n\n"),
  });
}

@Injectable()
export class InvitationMail implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private active?: Promise<void>;
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(Inbox) private readonly inbox: Inbox,
  ) {}
  onModuleInit() {
    if (this.env.INVITATION_EMAIL_ENABLED !== "true") return;
    this.timer = setInterval(() => {
      if (!this.active)
        this.active = this.runOne()
          .catch(() => {
            Logger.warn("Guest mail poll failed. Pending work will be retried.");
          })
          .finally(() => {
            this.active = undefined;
          });
    }, 1000);
  }
  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.active;
  }
  private async command(body: object) {
    const res = await fetch(
      new URL("/internal/invitation-delivery", this.env.INVITATION_SERVICE_ORIGIN),
      {
        method: "POST",
        headers: {
          authorization: "Bearer " + this.env.INVITATION_DELIVERY_TOKEN,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!res.ok) throw Error("Invitation command unavailable");
    return res.json();
  }
  private async prepare(job: Job) {
    const { actorId, eventId, guestId, correlationId } = job;
    const token = this.env.INTERNAL_SERVICE_TOKEN;
    if (!token || !this.env.USER_SERVICE_ORIGIN || !this.env.EMAIL_FROM)
      throw Error("Missing invitation sender configuration");
    const permissions = await fetchAuthoritativePermissions({
      userId: actorId,
      eventId,
      correlationId,
      internalServiceToken: token,
      userServiceOrigin: this.env.USER_SERVICE_ORIGIN,
    });
    if (
      !permissions?.isActive ||
      permissions.userId !== actorId ||
      !permissions.hasEventAccess ||
      !permissions.eventPermissions.includes("invitations.manage")
    )
      return null;
    const read = async (origin: string | undefined, path: string) => {
      const res = await fetch(new URL("/events/" + eventId + path, origin), {
        headers: {
          authorization: "Bearer " + token,
          "x-actor-id": actorId,
          "x-correlation-id": correlationId,
        },
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(3000),
      });
      if (res.status === 429 || res.status >= 500) throw Error("Dependency unavailable");
      return res.ok ? (await res.json()).data : null;
    };
    const [g, w] = await Promise.all([
      read(this.env.GUEST_SERVICE_ORIGIN, "/guests/" + guestId),
      read(this.env.EVENT_SERVICE_ORIGIN, ""),
    ]);
    const recipient = guest.safeParse(g).data,
      event = wedding.safeParse(w).data;
    if (
      !recipient ||
      recipient.id !== guestId ||
      recipient.eventId !== eventId ||
      recipient.version !== job.guestVersion ||
      !event ||
      event.id !== eventId
    )
      return null;
    return invitationMessage(this.env.EMAIL_FROM, recipient.email, event);
  }
  async runOne(transport: typeof fetch = fetch) {
    if (
      this.env.INVITATION_EMAIL_ENABLED !== "true" ||
      this.env.NOTIFICATION_EMAIL_ENABLED !== "true" ||
      !this.env.RESEND_API_KEY
    )
      return;
    const job = claim.nullable().parse((await this.command({ action: "claim" })).data);
    if (!job) return;
    const complete = async (outcome: object) => {
      await this.command({ id: job.id, leaseId: job.leaseId, ...outcome });
    };
    const fail = (code: string, retry = false, wait = 0) => {
      const now = new Date();
      const next = retry ? nextRetry(job.attempt, now, wait) : null;
      return complete({
        action: "failure",
        code,
        delayMs: next ? next.getTime() - now.getTime() : null,
      });
    };
    if (job.providerId) {
      const receipts = await this.inbox.db.resendReceipt.findMany({
        where: { providerId: job.providerId },
        select: { status: true },
      });
      if (
        receipts.some((r) => ["FAILED", "BOUNCED", "SUPPRESSED", "COMPLAINED"].includes(r.status))
      )
        return fail("BOUNCED");
      return complete({
        action: receipts.some((r) => r.status === "DELIVERED") ? "delivered" : "pending",
      });
    }
    if (job.attempt > 6) return fail("INTERRUPTED");
    if (
      (job.expiresAt && Date.parse(job.expiresAt) <= Date.now()) ||
      Date.now() - Date.parse(job.createdAt) >= 23 * 3600000
    )
      return fail("EXPIRED");
    let payload;
    try {
      payload = await this.prepare(job);
    } catch {
      return fail("DEPENDENCY", true);
    }
    if (!payload) return fail("INELIGIBLE");
    const hash = createHash("sha256").update(payload).digest("hex");
    if (job.payloadHash && hash !== job.payloadHash) return fail("CHANGED");
    await complete({ action: "pin", hash });
    const outcome = await sendResend(
      this.env.RESEND_API_KEY,
      "invitation/" + job.id,
      payload,
      transport,
    );
    if ("providerId" in outcome)
      return complete({ action: "sent", providerId: outcome.providerId });
    return fail("PROVIDER", outcome.retry, outcome.wait);
  }
}
