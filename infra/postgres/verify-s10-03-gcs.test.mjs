import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configuration, verifyStorage } from "./verify-s10-03-gcs.mjs";

const origin = "http://localhost:3000";
const input = {
  GCS_BUCKET: "wgms-test",
  GCS_SIGNER_EMAIL: "fixture@fixture.iam.gserviceaccount.com",
  WGMS_TEST_WEB_ORIGIN: origin,
};
test("preflight rejects missing, placeholder and production settings", async () => {
  await assert.rejects(
    configuration({}),
    /GCS_BUCKET.*GCS_SIGNER_EMAIL.*GCS_TOKEN_FILE.*WGMS_TEST_WEB_ORIGIN/,
  );
  for (const name of ["replace-with-dev-private-bucket", "wgms-production"])
    await assert.rejects(configuration({ ...input, GCS_BUCKET: name }), /GCS_BUCKET/);
  await assert.rejects(
    configuration({ ...input, WGMS_TEST_WEB_ORIGIN: "http://outside.invalid" }),
    /WGMS_TEST_WEB_ORIGIN/,
  );
});

async function fixture(t, mode) {
  const path = join(tmpdir(), "wgms-test-" + randomUUID());
  await writeFile(path, randomUUID(), { flag: "wx", mode: 0o600 });
  t.after(() => unlink(path));
  const config = await configuration({ ...input, GCS_TOKEN_FILE: path });
  const objects = new Map();
  const counts = { put: 0, removed: 0, expired: 0 };
  const transport = async (raw, opts) => {
    const url = new URL(raw);
    if (url.hostname === "iamcredentials.googleapis.com")
      return Response.json({ signedBlob: Buffer.alloc(256).toString("base64") });
    assert.equal(url.hostname, "storage.googleapis.com");
    if (url.searchParams.has("fields"))
      return Response.json({
        iamConfiguration: {
          publicAccessPrevention: mode === "public" ? "inherited" : "enforced",
          uniformBucketLevelAccess: { enabled: true },
        },
      });
    if (opts.method === "OPTIONS")
      return new Response(null, {
        headers:
          opts.headers.Origin === origin || mode === "wildcard"
            ? {
                "access-control-allow-origin": opts.headers.Origin,
                "access-control-allow-methods": "PUT",
                "access-control-allow-headers": "content-type, x-goog-if-generation-match",
              }
            : {},
      });
    if (opts.method === "PUT") {
      const id = url.pathname.split("/").at(-1);
      if (objects.has(id)) {
        counts.expired++;
        return new Response(null, { status: mode === "expiry" ? 412 : 403 });
      }
      assert.equal(opts.headers["x-goog-if-generation-match"], "0");
      assert.equal(opts.headers.authorization, undefined);
      counts.put++;
      if (mode === "lost") throw Error("sensitive-provider-output");
      objects.set(id, { bytes: opts.body, mime: opts.headers["Content-Type"] });
      return new Response(null, {
        headers: { "x-goog-generation": "123", "access-control-allow-origin": origin },
      });
    }
    const [prefix, id] = decodeURIComponent(url.pathname.split("/o/")[1]).split("/");
    const item = objects.get(id);
    if (!item) return new Response(null, { status: 404 });
    if (opts.method === "DELETE") {
      assert.equal(url.searchParams.get("generation"), "123");
      assert.equal(url.searchParams.get("ifGenerationMatch"), "123");
      assert.equal(prefix, "uploads");
      if (mode === "cleanup") return new Response(null, { status: 403 });
      objects.delete(id);
      counts.removed++;
      return new Response(null, { status: 204 });
    }
    if (prefix === "verdicts") {
      if (mode === "missing" || !item.seen) {
        item.seen = true;
        return new Response(null, { status: 404 });
      }
      return Response.json({
        generation: "123",
        mimeType: item.mime,
        sha256: createHash("sha256").update(item.bytes).digest("hex"),
        clean: mode !== "quarantine",
      });
    }
    if (url.searchParams.has("alt")) return new Response(item.bytes);
    return Response.json({
      generation: "123",
      bucket: input.GCS_BUCKET,
      name: "uploads/" + id,
      size: String(item.bytes.length),
      contentType: item.mime,
    });
  };
  return { counts, run: () => verifyStorage(config, transport, async () => {}) };
}

test("synthetic image and three generated reports use exact generation cleanup", async (t) => {
  const { counts, run } = await fixture(t, "ok");
  await run();
  assert.deepEqual(counts, { put: 4, removed: 4, expired: 1 });
});
for (const [mode, message, put, removed] of [
  ["public", /bucket and signing/, 0, 0],
  ["wildcard", /CORS/, 0, 0],
  ["lost", /create-only upload/, 1, 0],
  ["quarantine", /generation and scan/, 1, 1],
  ["missing", /generation and scan/, 1, 1],
  ["expiry", /signature expiry/, 1, 1],
  ["cleanup", /Verify cleanup/, 1, 0],
]) {
  test("fails safely for " + mode, async (t) => {
    const { counts, run } = await fixture(t, mode);
    await assert.rejects(run(), (error) => {
      assert.doesNotMatch(error.message, /sensitive-provider-output|X-Goog-Signature/);
      return message.test(error.message);
    });
    assert.equal(counts.put, put);
    assert.equal(counts.removed, removed);
  });
}
