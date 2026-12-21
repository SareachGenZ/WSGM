import { createHash } from "node:crypto";
import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpException,
  Inject,
  Param,
  Post,
  Query,
  StreamableFile,
} from "@nestjs/common";
import { z } from "zod";
import type { ReportJob } from "../generated/prisma/index.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { ReportingDatabase } from "./reporting-database.js";
import { ReportReader } from "./summary.controller.js";
import { filtersSchema } from "./summary.js";
import { auditExport } from "./export-worker.js";
import { mediaTypes, type Format } from "./export-formats.js";
import { exportsEnabled, ReportFiles } from "./report-files.js";

type RequestHeaders = Record<string, string | undefined>;
const request = z.strictObject({
  reportType: z.literal("SUMMARY"),
  format: z.enum(["CSV", "XLSX", "PDF"]),
  timezone: z.string().min(1).max(100),
  filters: z
    .record(z.string(), z.string())
    .default({})
    .refine((f) => !("limit" in f || "offset" in f))
    .pipe(filtersSchema),
});

function present(job: ReportJob) {
  const { id, eventId, format, status, createdAt, snapshotAt, expiresAt, errorCode } = job;
  return {
    jobId: id,
    eventId,
    format,
    status: expiresAt && expiresAt.getTime() <= Date.now() ? "EXPIRED" : status,
    createdAt,
    snapshotAt,
    expiresAt,
    errorCode,
  };
}

@Controller("events/:eventId/reports/exports")
export class ExportController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(ReportingDatabase) private readonly database: ReportingDatabase,
    @Inject(ReportReader) private readonly reader: ReportReader,
  ) {}

  private async access(rawId: string, headers: RequestHeaders, query: unknown) {
    const context = await this.reader.authorize(rawId, headers, "export");
    if (!z.strictObject({}).safeParse(query).success) throw context.fail(400, "BAD_REQUEST");
    if (!exportsEnabled(this.env)) throw context.unavailable();
    return context;
  }

  @Post()
  @HttpCode(202)
  @Header("Cache-Control", "private, no-store")
  async create(
    @Param("eventId") rawId: string,
    @Headers() headers: RequestHeaders,
    @Query() query: unknown,
    @Body() body: unknown,
  ) {
    const { actorId, eventId, correlationId, fail, unavailable } = await this.access(
      rawId,
      headers,
      query,
    );
    const key = z.uuid().safeParse(headers["idempotency-key"]).data;
    const input = request.safeParse(body).data;
    if (!key || !input) throw fail(422, "VALIDATION_ERROR");
    const { format, timezone, filters } = input;
    const filtersJson = JSON.parse(
      JSON.stringify({ ...filters, offset: undefined, limit: undefined }),
    ) as Record<string, string>;
    const requestHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    const job = await this.database
      .get()
      .$transaction(async (tx) => {
        await tx.reportJob.createMany({
          skipDuplicates: true,
          data: {
            eventId,
            requestedBy: actorId,
            correlationId,
            key,
            format,
            timezone,
            filtersJson,
            requestHash,
          },
        });
        return tx.reportJob.findUniqueOrThrow({ where: { eventId_key: { eventId, key } } });
      })
      .catch(() => {
        throw unavailable();
      });
    if (job.requestedBy !== actorId || job.requestHash !== requestHash)
      throw fail(409, "IDEMPOTENCY_CONFLICT");
    return { data: present(job), correlationId };
  }

  @Get(":jobId")
  @Header("Cache-Control", "private, no-store")
  async status(
    @Param("eventId") rawId: string,
    @Param("jobId") id: string,
    @Headers() headers: RequestHeaders,
    @Query() query: unknown,
  ) {
    const { actorId, eventId, correlationId, fail, unavailable } = await this.access(
      rawId,
      headers,
      query,
    );
    if (!z.uuid().safeParse(id).success) throw fail(404, "NOT_FOUND");
    const job = await this.database
      .get()
      .reportJob.findFirst({ where: { id, eventId, requestedBy: actorId } })
      .catch(() => {
        throw unavailable();
      });
    if (!job) throw fail(404, "NOT_FOUND");
    return { data: present(job), correlationId };
  }

  @Post(":jobId/download")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async download(
    @Param("eventId") rawId: string,
    @Param("jobId") id: string,
    @Headers() headers: RequestHeaders,
    @Query() query: unknown,
  ) {
    const { actorId, eventId, correlationId, fail, unavailable } = await this.access(
      rawId,
      headers,
      query,
    );
    if (!z.uuid().safeParse(id).success) throw fail(404, "NOT_FOUND");
    const db = this.database.get();
    const scope = { id, eventId, requestedBy: actorId, status: "SUCCEEDED" as const };
    const job = await db.reportJob
      .findFirst({
        where: { ...scope, expiresAt: { gt: new Date() } },
        include: { artifact: this.env.NODE_ENV !== "production" },
      })
      .catch(() => {
        throw unavailable();
      });
    if (!job) throw fail(404, "NOT_FOUND");
    // Never perform network I/O inside the audit transaction.
    const content = job.fileId
      ? await new ReportFiles(this.env, job, correlationId)
          .read(job.fileId)
          .catch((error: unknown) => {
            if (error instanceof HttpException && error.getStatus() === 403)
              throw fail(403, "FORBIDDEN");
            if (error instanceof HttpException && error.getStatus() === 404)
              throw fail(404, "NOT_FOUND");
            throw unavailable();
          })
      : this.env.NODE_ENV !== "production"
        ? job.artifact?.content
        : null;
    if (!content) throw fail(404, "NOT_FOUND");
    await this.access(rawId, headers, query);
    const file = await db
      .$transaction(async (tx) => {
        const current = await tx.reportJob.findFirst({
          where: {
            ...scope,
            fileId: job.fileId,
            format: job.format,
            expiresAt: { gt: new Date() },
          },
        });
        if (!current) return null;
        await tx.outboxEvent.create({ data: auditExport(current, correlationId, true) });
        return { content, format: current.format as Format };
      })
      .catch(() => {
        throw unavailable();
      });
    if (!file) throw fail(404, "NOT_FOUND");
    return new StreamableFile(Buffer.from(file.content), {
      type: mediaTypes[file.format],
      disposition:
        'attachment; filename="gift-summary-' + id + "." + file.format.toLowerCase() + '"',
    });
  }
}
