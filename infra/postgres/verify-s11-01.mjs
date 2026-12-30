// Run after building the workspace. All users and databases are disposable.
import { execFileSync } from "node:child_process";
import { withPostgres } from "./disposable-postgres.mjs";

const shared = ["user", "event", "guest", "collection", "gift", "reporting"];
const batches = [
  ["verify-s5-08.mjs", ["gift"]],
  ["verify-s5-04.mjs", [...shared, "audit"]],
  ["verify-s4-07.mjs", [...shared, "auth"]],
];

const sessions = process.argv.includes("--sessions");
const keyboard = process.argv.includes("--keyboard");
const account = process.argv.includes("--account");
const archive = process.argv.includes("--archive");
const reports = process.argv.includes("--reports");
const csv = process.argv.includes("--csv");
const revocation = process.argv.includes("--revocation");
const privacy = process.argv.includes("--privacy");
const rateLimit = process.argv.includes("--rate-limit");
const a11y = process.argv.includes("--a11y");
const concurrency = process.argv.includes("--concurrency");
const matrix = process.argv.includes("--matrix");
const tablet = process.argv.includes("--tablet");
const standalone = process.argv.includes("--standalone");
if (standalone && !matrix) throw Error("Use --standalone with --matrix");
if (tablet && !matrix) throw Error("Use --tablet with --matrix");
if (
  [
    keyboard,
    sessions,
    account,
    archive,
    reports,
    csv,
    revocation,
    privacy,
    rateLimit,
    a11y,
    concurrency,
    matrix,
  ].filter(Boolean).length > 1
)
  throw Error("Choose one acceptance workflow");
if (
  (sessions || keyboard || account || reports || csv || a11y || standalone) &&
  !process.env.WGMS_TEST_CHROME
)
  throw Error("Set WGMS_TEST_CHROME to Chrome's executable path");
for (const [script, services] of concurrency
  ? [batches[0], batches[1], ["verify-s8-01.mjs", ["reporting"]]]
  : account
    ? [["verify-s4-07.mjs", ["auth", "user", "event", "guest", "notification", "invitation"]]]
    : rateLimit
      ? [["verify-s11-rate-limit.mjs", ["auth", "user"]]]
      : sessions || csv
        ? [["verify-s4-07.mjs", ["auth", "user", "event", "guest"]]]
        : a11y
          ? [["verify-s4-07.mjs", [...shared, "auth", "invitation", "notification"]]]
          : matrix
            ? [["verify-s4-07.mjs", [...shared, "auth", "invitation"]]]
            : keyboard || archive || reports || revocation || privacy
              ? [batches[2]]
              : batches) {
  await withPostgres(services, async (urls) => {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) =>
        /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|APPDATA|LOCALAPPDATA|HOME|USERPROFILE)$/i.test(
          key,
        ),
      ),
    );
    for (const [service, url] of Object.entries(urls))
      env["WGMS_TEST_" + service.toUpperCase() + "_URL"] = url;
    if (account) env.WGMS_TEST_ACCOUNT_CHROME = process.env.WGMS_TEST_CHROME;
    if (reports) env.WGMS_TEST_REPORT_CHROME = process.env.WGMS_TEST_CHROME;
    if (csv) env.WGMS_TEST_CSV_CHROME = process.env.WGMS_TEST_CHROME;
    if (sessions) env.WGMS_TEST_SESSION_CHROME = process.env.WGMS_TEST_CHROME;
    if (keyboard) env.WGMS_TEST_KEYBOARD_CHROME = process.env.WGMS_TEST_CHROME;
    if (a11y) {
      env.WGMS_TEST_A11Y_CHROME = process.env.WGMS_TEST_CHROME;
      if (process.env.WGMS_A11Y_REPORT) env.WGMS_A11Y_REPORT = process.env.WGMS_A11Y_REPORT;
      if (process.env.WGMS_A11Y_STRICT) env.WGMS_A11Y_STRICT = process.env.WGMS_A11Y_STRICT;
    }
    const args = ["infra/postgres/" + script];
    if (matrix) {
      if (!process.env.WGMS_PLAYWRIGHT_ROOT)
        throw Error("Set WGMS_PLAYWRIGHT_ROOT to the temporary Playwright install directory");
      env.WGMS_PLAYWRIGHT_ROOT = process.env.WGMS_PLAYWRIGHT_ROOT;
      if (standalone) {
        // Keep this separate from WGMS_TEST_CHROME, which enables unrelated fixture paths.
        env.WGMS_MATRIX_EXECUTABLE = process.env.WGMS_TEST_CHROME;
      } else if (process.env.WGMS_TEST_WEBKIT === "1") {
        env.WGMS_TEST_WEBKIT = "1";
        if (process.env.PLAYWRIGHT_BROWSERS_PATH)
          env.PLAYWRIGHT_BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH;
      }
      args.push("--matrix");
      if (tablet) args.push("--tablet");
    }
    if (archive) args.push("--archive");
    if (revocation) args.push("--revocation");
    if (privacy) args.push("--privacy");
    if (a11y) args.push("--a11y");
    const run = () =>
      execFileSync(process.execPath, args, {
        env,
        stdio: "inherit",
        windowsHide: true,
      });
    if (script === "verify-s8-01.mjs") {
      const { withBroker } = await import("./verify-event-guest-relays.mjs");
      await withBroker(({ url }) => {
        env.WGMS_TEST_BROKER_URL = url;
        run();
      });
    } else run();
  });
}
