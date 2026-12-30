import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const repoRoot = process.cwd();

test("Railway manifest covers all 12 backend services with isolated DBs and private ingress", () => {
  const catalog = JSON.parse(
    fs.readFileSync(path.join(repoRoot, "infra/deploy/railway/services.json"), "utf8"),
  );
  assert.equal(catalog.services.length, 12, "Expected gateway + 11 domain services");

  const ports = new Set();
  const dbKeys = new Set();
  const publicServices = [];

  for (const svc of catalog.services) {
    assert.ok(
      fs.existsSync(path.join(repoRoot, svc.dockerfilePath)),
      `Missing Dockerfile for ${svc.name}: ${svc.dockerfilePath}`,
    );
    assert.equal(svc.healthcheckPath, "/health/ready");
    assert.ok(!ports.has(svc.port), `Duplicate port ${svc.port}`);
    ports.add(svc.port);

    if (svc.ingress !== "private_only") {
      publicServices.push(svc.name);
    }

    if (svc.name === "gateway") {
      assert.equal(svc.databaseEnvKey, null, "Gateway owns no business database");
      assert.equal(svc.deployWave, 4, "Gateway deploys after all backend waves");
      assert.ok(svc.requiredEnvKeys.includes("TRUST_PROXY_HEADERS"));
      assert.ok(svc.requiredEnvKeys.includes("AUTH_RATE_LIMIT_ACCOUNT_MAX"));
    } else {
      assert.ok(svc.databaseEnvKey, `Persistent service ${svc.name} must declare its own DB URL`);
      assert.ok(
        !dbKeys.has(svc.databaseEnvKey),
        `Shared DB key ${svc.databaseEnvKey} violates ADR-001`,
      );
      dbKeys.add(svc.databaseEnvKey);
      assert.ok(
        fs.existsSync(path.join(repoRoot, svc.migrationWorkdir, "prisma/schema.prisma")),
        `Missing Prisma schema for ${svc.name}`,
      );
    }
  }

  assert.deepEqual(
    publicServices,
    ["gateway"],
    "Only gateway may be publicly reachable via Cloudflare",
  );
  assert.equal(dbKeys.size, 11, "All 11 persistent domain services must own distinct databases");
});

test("Vercel and Cloudflare deployment templates enforce HTTPS, BFF KV, and edge protections", () => {
  const vercel = JSON.parse(
    fs.readFileSync(path.join(repoRoot, "infra/deploy/vercel/vercel.template.json"), "utf8"),
  );
  assert.equal(vercel.framework, "nextjs");
  assert.equal(vercel.wgmsNotes.rootDirectory, "apps/web");
  for (const key of [
    "AUTH_SECRET",
    "AUTH_URL",
    "API_GATEWAY_URL",
    "BFF_SESSION_KV_URL",
    "BFF_SESSION_KV_TOKEN",
  ]) {
    assert.ok(
      vercel.wgmsNotes.requiredServerOnlyEnvKeys.includes(key),
      `Missing Vercel env key ${key}`,
    );
  }

  const cf = JSON.parse(
    fs.readFileSync(
      path.join(repoRoot, "infra/deploy/cloudflare/edge-security.template.json"),
      "utf8",
    ),
  );
  assert.equal(cf.tlsAndTransport.sslMode, "strict");
  assert.equal(cf.tlsAndTransport.alwaysUseHttps, true);
  assert.ok(cf.wafCustomRules.some((r) => r.name === "block-internal-routes-at-edge"));
  assert.ok(cf.edgeRateLimitingRules.some((r) => r.name === "auth-credential-endpoints"));
});
