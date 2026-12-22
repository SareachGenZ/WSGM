import { randomUUID } from "node:crypto";
import {
  Body,
  Controller,
  Header,
  Headers,
  HttpCode,
  HttpException,
  Inject,
  Param,
  Post,
  StreamableFile,
} from "@nestjs/common";
import { verifyInternalServiceBearer, fetchAuthoritativePermissions } from "@wgms/authz";
import { FILE_AND_RETENTION_POLICY as policy } from "@wgms/contracts";
import { z } from "zod";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { Uploads, uuid } from "./uploads.js";
import { FileError, PrivateStorage } from "./storage.js";

const media = {
  CSV: "text/csv",
  XLSX: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  PDF: "application/pdf",
};
const path = z.strictObject({ eventId: uuid, jobId: uuid });
const format = z.enum(["CSV", "XLSX", "PDF"]);
const input = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("prepare"),
    format,
    sizeBytes: z.int().positive().max(policy.maxUploadBytes),
    checksum: z.string().regex(/^[0-9a-f]{64}$/),
    expiresAt: z.iso.datetime(),
  }),
  z.strictObject({ action: z.literal("confirm"), format, fileId: uuid }),
  z.strictObject({ action: z.literal("read"), format, fileId: uuid }),
]);

@Controller("internal/events/:eventId/report-files")
export class ReportFilesController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(Uploads) private readonly uploads: Uploads,
    @Inject(PrivateStorage) private readonly storage: PrivateStorage,
  ) {}

  @Post(":jobId")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  async handle(
    @Param() params: unknown,
    @Headers() headers: Record<string, string | undefined>,
    @Body() body: unknown,
  ) {
    const correlationId = uuid.safeParse(headers["x-correlation-id"]).data ?? randomUUID();
    try {
      const {
        REPORT_FILE_TOKEN,
        INTERNAL_SERVICE_TOKEN: internalServiceToken,
        USER_SERVICE_ORIGIN: userServiceOrigin,
      } = this.env;
      if (!verifyInternalServiceBearer(headers.authorization, REPORT_FILE_TOKEN))
        throw new FileError(401);
      if (
        !internalServiceToken ||
        !userServiceOrigin ||
        !this.env.DATABASE_URL ||
        !this.env.GCS_TOKEN_FILE
      )
        throw new FileError(503);
      const actor = uuid.safeParse(headers["x-actor-id"]).data;
      const scope = path.safeParse(params).data;
      const request = input.safeParse(body).data;
      if (!actor || !scope || !request) throw new FileError(400);
      const { eventId, jobId } = scope;
      const authorize = async () => {
        const access = await fetchAuthoritativePermissions({
          userId: actor,
          eventId,
          internalServiceToken,
          userServiceOrigin,
          correlationId,
        });
        if (
          !access?.isActive ||
          access.userId !== actor ||
          !access.hasEventAccess ||
          !["reports.read", "reports.export"].every((p) => access.eventPermissions.includes(p))
        )
          throw new FileError(403);
      };
      await authorize();
      const files = this.uploads.db.fileObject;
      const binding = {
        eventId,
        ownerId: jobId,
        ownerType: "REPORT" as const,
        generatedReport: true,
        uploaderId: actor,
        mimeType: media[request.format],
      };
      if (request.action === "prepare") {
        const expiresAt = new Date(request.expiresAt);
        const now = Date.now();
        if (
          expiresAt.getTime() <= now + 300000 ||
          expiresAt.getTime() > now + policy.exportExpiryDays * 86400000
        )
          throw new FileError(400);
        const id = randomUUID();
        const file = await files.create({
          data: {
            ...binding,
            id,
            objectKey: "uploads/" + id,
            expiresAt,
            sizeBytes: request.sizeBytes,
            checksum: request.checksum,
          },
        });
        const signed = await this.storage.sign(file, new Date(now + 300000));
        return { data: { ...scope, fileId: id, uploadUrl: signed.uploadUrl }, correlationId };
      }
      const file = await files.findFirst({
        where: { ...binding, id: request.fileId, expiresAt: { gt: new Date() } },
      });
      if (!file || !file.expiresAt) throw new FileError(404);
      if (request.action === "read") {
        if (file.status !== "READY") throw new FileError(404);
        const bytes = await this.storage.download(file);
        await authorize();
        if (file.expiresAt.getTime() <= Date.now()) throw new FileError(404);
        return new StreamableFile(bytes, { type: file.mimeType, length: bytes.length });
      }
      let status = file.status;
      if (status === "INTENT" || status === "UPLOADED") {
        const { state, generation } = await this.storage.inspect(file);
        if (state === "READY") await authorize();
        const saved = await files.updateMany({
          where: { id: file.id, status, expiresAt: { gt: new Date() } },
          data: { status: state, generation },
        });
        if (!saved.count) throw new FileError(409);
        status = state;
      }
      if (status !== "READY" && status !== "UPLOADED") throw new FileError(422);
      return { data: { ...scope, fileId: file.id, status }, correlationId };
    } catch (e) {
      const status = e instanceof FileError ? e.status : 503;
      const codes: Record<number, string> = {
        400: "BAD_REQUEST",
        401: "UNAUTHENTICATED",
        403: "FORBIDDEN",
        404: "NOT_FOUND",
        409: "CONFLICT",
        422: "VALIDATION_ERROR",
      };
      throw new HttpException(
        {
          error: {
            code: codes[status] ?? "SERVICE_UNAVAILABLE",
            message: "Report file unavailable",
            fieldErrors: [],
          },
          correlationId,
        },
        status,
      );
    }
  }
}
