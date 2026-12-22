import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();
export async function withPostgres(services, run) {
  const password = uuid();
  const container = docker(
    "run",
    "--rm",
    "-d",
    "--pull=never",
    "-p",
    "127.0.0.1::5432",
    "-e",
    "POSTGRES_PASSWORD=" + password,
    "public.ecr.aws/docker/library/postgres:16-alpine",
  );
  assert.match(container, /^[a-f0-9]{64}$/);
  try {
    const port = docker("port", container, "5432/tcp").match(/^127\.0\.0\.1:(\d+)$/)?.[1];
    assert.ok(port);
    for (let i = 0; i < 80; i++) {
      try {
        if (
          docker("exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "postgres").includes(
            "accepting connections",
          )
        )
          break;
      } catch {
        /* Postgres is still starting. */
      }
      await delay(250);
    }
    const urls = {};
    for (const service of services) {
      const db = "wgms_" + service + "_db",
        owner = service + "_migrator",
        runtime = service + "_app";
      const url = (role) =>
        "postgresql://" + role + ":" + password + "@127.0.0.1:" + port + "/" + db;
      docker(
        "exec",
        container,
        "psql",
        "-U",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        "CREATE ROLE " +
          owner +
          " LOGIN PASSWORD '" +
          password +
          "'; CREATE ROLE " +
          runtime +
          " LOGIN PASSWORD '" +
          password +
          "'",
        "-c",
        "CREATE DATABASE " + db + " OWNER " + owner,
      );
      execFileSync(
        process.execPath,
        ["./node_modules/prisma/build/index.js", "migrate", "deploy"],
        {
          cwd: "apps/" + service + "-service",
          env: { ...process.env, [service.toUpperCase() + "_DATABASE_URL"]: url(owner) },
          stdio: "inherit",
        },
      );
      urls[service] = url(runtime);
    }
    await run(urls);
  } finally {
    docker("stop", "-t", "2", container);
  }
}
