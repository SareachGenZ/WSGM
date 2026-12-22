import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Operations provides the latest completed job and the last successful recovery point.
export function backupMetrics(snapshot, now = Date.now()) {
  const success = snapshot?.lastJobSucceeded;
  const point = snapshot?.lastSuccessfulRecoveryPoint;
  const timestamp = typeof point === "string" ? Date.parse(point) : NaN;
  if (
    typeof success !== "boolean" ||
    !Number.isFinite(timestamp) ||
    timestamp <= 0 ||
    timestamp > now ||
    new Date(timestamp).toISOString() !== point
  ) {
    throw Error("Invalid backup status");
  }
  return (
    "wgms_postgres_backup_success " +
    Number(success) +
    "\nwgms_postgres_recovery_point_seconds " +
    Math.floor(timestamp / 1000) +
    "\n"
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.stdout.write(backupMetrics(JSON.parse(readFileSync(0, "utf8"))));
  } catch {
    process.stdout.write("wgms_postgres_backup_success 0\n");
    process.exitCode = 1;
  }
}
