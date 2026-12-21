import { strict as assert } from "node:assert";
import test from "node:test";
import { backupMetrics } from "./backup-metrics.mjs";

test("exposes only backup result and recovery point, even when the latest job failed", () => {
  const snapshot = {
    lastSuccessfulRecoveryPoint: new Date(1000000).toISOString(),
    lastJobSucceeded: false,
    detail: "private",
  };
  assert.equal(
    backupMetrics(snapshot, 2000000),
    "wgms_postgres_backup_success 0\nwgms_postgres_recovery_point_seconds 1000\n",
  );
  assert.match(backupMetrics({ ...snapshot, lastJobSucceeded: true }, 2000000), /backup_success 1/);
  assert.throws(() => backupMetrics(snapshot, 500000));
  for (const invalid of [
    null,
    {},
    { ...snapshot, lastJobSucceeded: "true" },
    { ...snapshot, lastSuccessfulRecoveryPoint: "bad" },
  ])
    assert.throws(() => backupMetrics(invalid));
});
