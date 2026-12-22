// Opt-in storage verification only. No application database, guest data or IAM changes.
import { randomUUID } from "node:crypto";
import { stat, realpath } from "node:fs/promises";
import { isAbsolute, relative, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PrivateStorage, digest } from "../../apps/file-service/dist/storage.js";
import { renderExport, mediaTypes } from "../../apps/reporting-service/dist/export-formats.js";

export async function configuration(env) {
  const {
    GCS_BUCKET: bucket,
    GCS_SIGNER_EMAIL: signer,
    GCS_TOKEN_FILE: token,
    WGMS_TEST_WEB_ORIGIN: origin,
  } = env;
  const missing = [];
  if (
    !/^[a-z][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket ?? "") ||
    /^(replace-|example-)|(^|-)prod(uction)?(-|$)/.test(bucket)
  )
    missing.push("GCS_BUCKET");
  if (!/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(signer ?? ""))
    missing.push("GCS_SIGNER_EMAIL");
  if (!token || !isAbsolute(token)) missing.push("GCS_TOKEN_FILE");
  if (
    !origin ||
    !URL.canParse(origin) ||
    new URL(origin).origin !== origin ||
    !(origin.startsWith("https://") || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))
  )
    missing.push("WGMS_TEST_WEB_ORIGIN");
  if (missing.length) throw new Error("Missing or invalid settings: " + missing.join(", "));
  const path = await realpath(token).catch(() => null);
  const info = path && (await stat(path).catch(() => null));
  const rel = path && relative(await realpath("."), path);
  if (
    !info?.isFile() ||
    !info.size ||
    info.size > 16384 ||
    !(isAbsolute(rel) || rel.startsWith(".." + sep))
  )
    throw new Error(
      "Use a nonempty, externally refreshed access token file outside the workspace.",
    );
  return { GCS_BUCKET: bucket, GCS_SIGNER_EMAIL: signer, GCS_TOKEN_FILE: path, origin };
}

function check(ok, message) {
  if (!ok) throw new Error(message);
}
async function cors(transport, url, origin) {
  const headers = ["content-type", "x-goog-if-generation-match"];
  const options = async (site) =>
    transport(url, {
      method: "OPTIONS",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        Origin: site,
        "Access-Control-Request-Method": "PUT",
        "Access-Control-Request-Headers": headers.join(","),
      },
    });
  const denied = await options("https://foreign.invalid");
  check(!denied.headers.has("access-control-allow-origin"), "Unexpected foreign CORS grant");
  const allowed = await options(origin);
  const values = (name) =>
    (allowed.headers.get("access-control-allow-" + name) ?? "")
      .toLowerCase()
      .split(",")
      .map((v) => v.trim());
  check(
    allowed.ok &&
      allowed.headers.get("access-control-allow-origin") === origin &&
      values("methods").includes("put") &&
      headers.every((h) => values("headers").includes(h)),
    "Upload preflight rejected",
  );
}

export async function verifyStorage(config, transport = fetch, sleep = delay) {
  const storage = new PrivateStorage(config, transport);
  const summary = {
    eventId: randomUUID(),
    timezone: "Asia/Phnom_Penh",
    filters: { offset: 0 },
    nextOffset: null,
    reconciliation: { snapshotAt: new Date().toISOString() },
    verifiedCount: 0,
    rows: [],
  };
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  for (const format of ["PNG", "CSV", "XLSX", "PDF"]) {
    const image = format === "PNG";
    const bytes = image ? png : renderExport(summary, format, new Date());
    const id = randomUUID();
    const file = {
      id,
      objectKey: "uploads/" + id,
      mimeType: image ? "image/png" : mediaTypes[format].split(";")[0],
      sizeBytes: bytes.length,
      checksum: digest(bytes),
      generation: null,
      evidenceHold: false,
    };
    let stage = "bucket and signing",
      sent = false,
      expires = 0;
    try {
      const signed = await storage.sign(file, new Date(Date.now() + 30000));
      expires = Date.parse(signed.uploadExpiresAt);
      const url = new URL(signed.uploadUrl);
      check(
        url.origin === "https://storage.googleapis.com" &&
          url.pathname === "/" + config.GCS_BUCKET + "/" + file.objectKey,
        "Invalid destination",
      );
      if (image) {
        stage = "CORS";
        await cors(transport, url, config.origin);
      }
      const upload = () =>
        transport(url, {
          method: "PUT",
          body: bytes,
          headers: { ...signed.headers, ...(image ? { Origin: config.origin } : {}) },
          credentials: "omit",
          redirect: "error",
          signal: AbortSignal.timeout(15000),
        });
      stage = "create-only upload";
      sent = true;
      const put = await upload();
      check(put.ok, "Upload failed");
      const generation = put.headers.get("x-goog-generation");
      if (/^[1-9]\d{0,24}$/.test(generation ?? "")) file.generation = generation;
      if (image)
        check(
          put.headers.get("access-control-allow-origin") === config.origin,
          "Missing CORS response",
        );
      stage = "generation and scan";
      for (let attempt = 0; attempt < 12; attempt++) {
        const result = await storage.inspect(file);
        check(result.state !== "QUARANTINED", "Rejected object");
        file.generation = result.generation;
        if (result.state === "READY") break;
        check(attempt < 11, "Scanner timeout");
        await sleep(5000);
      }
      stage = "download";
      check((await storage.download(file)).equals(bytes), "Content mismatch");
      if (image) {
        stage = "signature expiry";
        await sleep(Math.max(0, expires - Date.now() + 3000));
        check((await upload()).status === 403, "Expected expired signature denial");
      }
    } catch {
      // Provider exceptions can contain a signed URL. Only expose the synthetic file ID.
      throw new Error(format + " verification failed during " + stage + " for " + id);
    } finally {
      if (file.generation) {
        try {
          // A still-valid create-only URL could be reused once the object is gone.
          if (expires + 3000 > Date.now()) await sleep(expires + 3000 - Date.now());
          await storage.remove({ ...file, status: "EXPIRED" });
          try {
            await storage.download(file);
            throw new Error("Still readable");
          } catch (error) {
            if (error.status !== 410) throw error;
          }
        } catch {
          throw new Error("Verify cleanup of uploads/" + id + " generation " + file.generation);
        }
      } else if (sent)
        console.warn("No verified generation. Inspect synthetic uploads/" + id + " manually.");
    }
    console.log(format + " verified and removed");
  }
}

if (import.meta.main) {
  try {
    const config = await configuration(process.env);
    if (process.argv.length === 2) console.log("Configuration present. No provider requests made.");
    else {
      check(
        process.argv.length === 4 &&
          process.argv[2] === "--live" &&
          process.argv[3] === config.GCS_BUCKET,
        "Live verification requires --live and the matching isolated test bucket name.",
      );
      await verifyStorage(config);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
