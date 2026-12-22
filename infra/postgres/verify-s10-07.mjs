// Run from the repository root after pnpm build. No live provider configuration is needed.
import { spawnSync } from "node:child_process";
import { isAbsolute } from "node:path";
import { accessSync } from "node:fs";

const chrome = process.env.WGMS_TEST_CHROME;
if (!chrome || !isAbsolute(chrome)) throw Error("Set WGMS_TEST_CHROME to the Chrome executable");
accessSync(chrome);
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|APPDATA|LOCALAPPDATA|HOME|USERPROFILE)$/i.test(
      key,
    ),
  ),
);
const checks = [
  ["Backup status", "--test", "infra/monitoring/backup-metrics.test.mjs"],
  ["Reporting metrics", "--test", "infra/monitoring/reporting.test.mjs"],
  ["Local communications configuration", "--test", "infra/dev/services.test.mjs"],
  ["Synthetic storage", "--test", "infra/postgres/verify-s10-03-gcs.test.mjs"],
  ["Private files and exports", "infra/postgres/verify-s10-03.mjs"],
  ["Settings", "infra/postgres/verify-s10-04.mjs"],
  ["Audit and monitoring", "infra/postgres/verify-s10-04.mjs", "--audit"],
  ["Communications", "infra/postgres/verify-s10-04.mjs", "--communications"],
  ["Guest invitation email", "infra/postgres/verify-s10-04.mjs", "--guest-mail"],
];
for (const [name, ...args] of checks) {
  const result = spawnSync(process.execPath, args, {
    env: { ...env, WGMS_TEST_FILE_CHROME: chrome, WGMS_TEST_SETTINGS_CHROME: chrome },
    stdio: "inherit",
    windowsHide: true,
  });
  const passed = result.status === 0;
  console.log("WG-S10-07", name, passed ? "PASS" : "FAIL");
  if (!passed) process.exitCode = 1;
}
