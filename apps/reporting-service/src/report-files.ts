import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { FILE_AND_RETENTION_POLICY as policy } from "@wgms/contracts";
import { z } from "zod";
import { ForbiddenException, NotFoundException } from "@nestjs/common";
import type { ReportJob } from "../generated/prisma/index.js";
import type { ServiceEnv } from "./config/env.js";
import { mediaTypes, type Format } from "./export-formats.js";

export function exportsEnabled(env: ServiceEnv) {
  return (
    !!env.DATABASE_URL &&
    (env.NODE_ENV !== "production" ||
      !!(
        env.FILE_SERVICE_ORIGIN &&
        env.REPORT_FILE_TOKEN &&
        env.INTERNAL_SERVICE_TOKEN &&
        env.USER_SERVICE_ORIGIN
      ))
  );
}

export class ReportFiles {
  constructor(
    private readonly env: ServiceEnv,
    private readonly job: ReportJob,
    private readonly correlationId: string,
  ) {}

  private get mime() {
    return mediaTypes[this.job.format as Format].split(";")[0] ?? "";
  }
  private async call(action: string, body: Record<string, unknown>) {
    const { REPORT_FILE_TOKEN: token, FILE_SERVICE_ORIGIN: origin } = this.env;
    if (!token || !origin) throw new Error("Private exports unavailable");
    const { eventId, id, requestedBy, format } = this.job;
    const res = await fetch(
      new URL("/internal/events/" + eventId + "/report-files/" + id, origin),
      {
        method: "POST",
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(25000),
        headers: {
          authorization: "Bearer " + token,
          "x-actor-id": requestedBy,
          "x-correlation-id": this.correlationId,
          "content-type": "application/json",
        },
        body: JSON.stringify({ action, format, ...body }),
      },
    );
    if (res.status === 403) throw new ForbiddenException();
    if (res.status === 404) throw new NotFoundException();
    if (res.status !== 200) throw new Error("Private export request failed");
    return res;
  }
  private async receipt(action: string, body: Record<string, unknown>) {
    const { data } = await (await this.call(action, body)).json();
    return z
      .object({
        eventId: z.literal(this.job.eventId),
        jobId: z.literal(this.job.id),
        fileId: z.uuid(),
        uploadUrl: z.string().optional(),
        status: z.enum(["READY", "UPLOADED"]).optional(),
      })
      .parse(data);
  }
  async store(content: Buffer, expiresAt: Date) {
    if (!content.length || content.length > policy.maxUploadBytes)
      throw new Error("Invalid report size");
    const { fileId, uploadUrl } = await this.receipt("prepare", {
      sizeBytes: content.length,
      checksum: createHash("sha256").update(content).digest("hex"),
      expiresAt,
    });
    const url = new URL(uploadUrl ?? "");
    if (
      url.origin !== "https://storage.googleapis.com" ||
      url.username ||
      url.password ||
      !url.pathname.endsWith("/uploads/" + fileId)
    )
      throw new Error("Invalid export destination");
    const put = await fetch(url, {
      method: "PUT",
      body: new Uint8Array(content),
      credentials: "omit",
      redirect: "error",
      headers: { "content-type": this.mime, "x-goog-if-generation-match": "0" },
      signal: AbortSignal.timeout(45000),
    });
    if (!put.ok) throw new Error("Export upload failed");
    const deadline = Date.now() + 60000;
    for (let attempt = 0; attempt < 12 && Date.now() < deadline; attempt++) {
      const result = await this.receipt("confirm", { fileId });
      if (result.fileId !== fileId || !result.status) throw new Error("Invalid file receipt");
      if (result.status === "READY") return fileId;
      await delay(Math.min(5000, 500 * 2 ** attempt));
    }
    throw new Error("Export scan pending");
  }
  async read(fileId: string) {
    const res = await this.call("read", { fileId });
    const length = Number(res.headers.get("content-length"));
    const stream = res.body?.getReader();
    if (
      !stream ||
      !Number.isSafeInteger(length) ||
      length <= 0 ||
      length > policy.maxUploadBytes ||
      res.headers.get("content-type")?.split(";")[0] !== this.mime
    )
      throw new Error("Invalid export response");
    const bytes = Buffer.alloc(length);
    let offset = 0;
    for (;;) {
      const { value, done } = await stream.read();
      if (done) break;
      if (offset + value.length > length) {
        await stream.cancel();
        throw new Error("Oversized export");
      }
      bytes.set(value, offset);
      offset += value.length;
    }
    if (offset !== length) throw new Error("Incomplete export");
    return bytes;
  }
}
