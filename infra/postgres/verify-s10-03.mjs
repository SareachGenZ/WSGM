// Run from the repo root after generating and building File, Reporting, Event and Gift.
// Optional WGMS_TEST_FILE_CHROME points to Chrome. Also build Web, Gateway,
// Auth, User, Guest and Collection (including generated Prisma clients) for this mode.
// Only a new loopback PostgreSQL container is used. All provider calls are synthetic.
import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withPostgres } from "./disposable-postgres.mjs";
import { AppModule } from "../../apps/file-service/dist/app.module.js";
import { Uploads } from "../../apps/file-service/dist/uploads.js";
import { FileLifecycle } from "../../apps/file-service/dist/lifecycle.js";
import { digest } from "../../apps/file-service/dist/storage.js";
import { ExportController } from "../../apps/reporting-service/dist/export.controller.js";
import { ExportWorker } from "../../apps/reporting-service/dist/export-worker.js";
import { ReportingDatabase } from "../../apps/reporting-service/dist/reporting-database.js";
import { ReportReader } from "../../apps/reporting-service/dist/summary.controller.js";
import { verifyPhotos } from "./verify-s10-03-photos.mjs";

const { NestFactory } = createRequire(
  new URL("../../apps/file-service/package.json", import.meta.url),
)("@nestjs/core");
const services = ["file", "reporting", "event", "gift"];
if (process.env.WGMS_TEST_FILE_CHROME) services.push("auth", "user", "guest", "collection");
await withPostgres(services, async (urls) => {
  const tokenFile = join(tmpdir(), "wgms-fixture-" + uuid());
  const originalFetch = globalThis.fetch;
  let app, database;
  try {
    writeFileSync(tokenFile, uuid(), { flag: "wx" });
    const eventId = uuid(),
      actor = uuid(),
      bucket = "wgms-fixture";
    const shared = {
      INTERNAL_SERVICE_TOKEN: uuid(),
      REPORT_FILE_TOKEN: uuid(),
      USER_SERVICE_ORIGIN: "http://user.test",
    };
    Object.assign(process.env, shared, {
      NODE_ENV: "test",
      DATABASE_URL: urls.file,
      GCS_TOKEN_FILE: tokenFile,
      GCS_BUCKET: bucket,
      GCS_SIGNER_EMAIL: "fixture@fixture.iam.gserviceaccount.com",
      EVENT_SERVICE_ORIGIN: "http://event.test",
      GIFT_SERVICE_ORIGIN: "http://gift.test",
      FILE_CLEANUP_ENABLED: "false",
      FILE_DOWNLOAD_SECRET: uuid(),
    });
    const objects = new Map();
    let revoked = false,
      revokeDuringRead = false,
      clean = true,
      pending = true,
      origin;
    globalThis.fetch = async (input, options = {}) => {
      const url = new URL(input);
      if (url.origin === origin) return originalFetch(input, options);
      if (url.hostname === "user.test")
        return Response.json({
          data: {
            userId: url.pathname.split("/")[3],
            authzVersion: 1,
            isActive: true,
            platformPermissions: [],
            eventPermissions: ["reports.read", "reports.export"],
            hasEventAccess: !revoked && url.searchParams.get("eventId") === eventId,
          },
        });
      if (url.hostname === "iamcredentials.googleapis.com")
        return Response.json({ signedBlob: Buffer.alloc(256).toString("base64") });
      assert.equal(url.hostname, "storage.googleapis.com");
      if (url.searchParams.has("fields"))
        return Response.json({
          iamConfiguration: {
            publicAccessPrevention: "enforced",
            uniformBucketLevelAccess: { enabled: true },
          },
        });
      if (options.method === "PUT") {
        assert.equal(options.headers["x-goog-if-generation-match"], "0");
        assert.equal(options.headers.authorization, undefined);
        const id = url.pathname.split("/").at(-1);
        objects.set(id, {
          bytes: Buffer.from(options.body),
          mime: options.headers["content-type"],
        });
        return new Response(null, { status: 200 });
      }
      const [prefix, id] = decodeURIComponent(url.pathname.split("/o/")[1]).split("/");
      const { bytes, mime } = objects.get(id);
      if (options.method === "DELETE") {
        assert.equal(url.searchParams.get("ifGenerationMatch"), "123");
        objects.delete(id);
        return new Response(null, { status: 204 });
      }
      if (prefix === "verdicts") {
        if (pending) {
          pending = false;
          return new Response(null, { status: 404 });
        }
        return Response.json({ generation: "123", sha256: digest(bytes), mimeType: mime, clean });
      }
      if (url.searchParams.has("alt")) {
        assert.equal(url.searchParams.get("generation"), "123");
        if (revokeDuringRead) revoked = true;
        return new Response(bytes);
      }
      return Response.json({
        name: "uploads/" + id,
        bucket,
        generation: "123",
        size: String(bytes.length),
        contentType: mime,
      });
    };
    app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    await app.listen(0, "127.0.0.1");
    origin = await app.getUrl();
    const env = {
      ...shared,
      NODE_ENV: "production",
      DATABASE_URL: urls.reporting,
      FILE_SERVICE_ORIGIN: origin,
    };
    database = new ReportingDatabase(env);
    const db = database.get(),
      reader = new ReportReader(env, database);
    const timezone = "Asia/Phnom_Penh";
    reader.load = async () => ({
      data: {
        eventId,
        timezone,
        filters: { offset: 0 },
        nextOffset: null,
        verifiedCount: 0,
        rows: [],
        freshness: { status: "RECONCILED", sourceWatermark: "a".repeat(64) },
        reconciliation: { snapshotAt: new Date().toISOString() },
      },
    });
    const api = new ExportController(env, database, reader),
      worker = new ExportWorker(env, database, reader);
    const headers = {
      authorization: "Bearer " + shared.INTERNAL_SERVICE_TOKEN,
      "x-actor-id": actor,
      "x-correlation-id": uuid(),
    };
    const create = async (format) => {
      const { data } = await api.create(
        eventId,
        { ...headers, "idempotency-key": uuid() },
        {},
        { reportType: "SUMMARY", timezone, format },
      );
      await worker.processNext();
      return db.reportJob.findUniqueOrThrow({ where: { id: data.jobId } });
    };
    for (const format of ["CSV", "XLSX", "PDF"]) {
      const job = await create(format);
      assert.equal(job.status, "SUCCEEDED", job.errorCode ?? format);
      assert.ok(job.fileId);
      assert.equal(job.expiresAt - job.snapshotAt, 7 * 86400000);
      const download = () => api.download(eventId, job.id, headers, {});
      const stream = await download(),
        chunks = [];
      for await (const chunk of stream.getStream()) chunks.push(chunk);
      assert.deepEqual(Buffer.concat(chunks), objects.get(job.fileId).bytes);
      const privateRead = (jobId, token, user = actor) =>
        fetch(origin + "/internal/events/" + eventId + "/report-files/" + jobId, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: "Bearer " + token,
            "x-actor-id": user,
          },
          body: JSON.stringify({ action: "read", format, fileId: job.fileId }),
        });
      assert.equal((await privateRead(job.id, shared.INTERNAL_SERVICE_TOKEN)).status, 401);
      assert.equal((await privateRead(uuid(), shared.REPORT_FILE_TOKEN)).status, 404);
      assert.equal((await privateRead(job.id, shared.REPORT_FILE_TOKEN, uuid())).status, 404);
      await assert.rejects(api.download(uuid(), job.id, headers, {}), { status: 403 });
      await assert.rejects(
        api.download(eventId, job.id, { ...headers, "x-actor-id": uuid() }, {}),
        {
          status: 404,
        },
      );
      await assert.rejects(
        app
          .get(FileLifecycle)
          .link({ eventId, uploaderId: actor, correlationId: uuid() }, job.fileId),
        { status: 404 },
      );
      revokeDuringRead = true;
      await assert.rejects(download(), { status: 403 });
      assert.equal(revoked, true);
      await assert.rejects(download(), { status: 403 });
      revoked = revokeDuringRead = false;
      await db.reportJob.update({ where: { id: job.id }, data: { expiresAt: new Date(0) } });
      await assert.rejects(download(), { status: 404 });
      assert.equal(await db.outboxEvent.count({ where: { aggregateId: job.id } }), 2);
      console.log(format, "passed private round trip, scope, revocation, expiry and audit");
    }
    clean = false;
    assert.equal((await create("PDF")).status, "FAILED");
    assert.equal(
      await app.get(Uploads).db.fileObject.count({ where: { status: "QUARANTINED" } }),
      1,
    );
    assert.equal(await db.exportArtifact.count(), 0);
    const lifecycle = app.get(FileLifecycle);
    await lifecycle.sweep(new Date(Date.now() + 8 * 86400000));
    assert.equal(
      await app
        .get(Uploads)
        .db.fileObject.count({ where: { status: "EXPIRED", purgedAt: { not: null } } }),
      4,
    );
    console.log("Quarantine and production byte isolation passed");
    clean = true;
    pending = true;
    await verifyPhotos({
      NestFactory,
      urls,
      origin,
      originalFetch,
      headers,
      fileDb: app.get(Uploads).db,
      lifecycle,
      setClean: (value) => {
        clean = value;
      },
    });
    if (process.env.WGMS_TEST_FILE_CHROME) {
      const env = Object.fromEntries(
        Object.entries(process.env).filter(([name]) =>
          /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|APPDATA|LOCALAPPDATA|HOME|USERPROFILE|WGMS_TEST_FILE_CHROME|WGMS_TEST_CHROME)$/i.test(
            name,
          ),
        ),
      );
      for (const [name, url] of Object.entries(urls))
        env["WGMS_TEST_" + name.toUpperCase() + "_URL"] = url;
      execFileSync(process.execPath, ["infra/postgres/verify-s4-07.mjs"], {
        env: { ...env, NEXT_TELEMETRY_DISABLED: "1" },
        stdio: "inherit",
        windowsHide: true,
      });
    }
  } finally {
    globalThis.fetch = originalFetch;
    try {
      await Promise.all([app?.close(), database?.onModuleDestroy()]);
    } finally {
      unlinkSync(tokenFile);
    }
  }
});
