// Run from the repo root with built services and generated clients.
import { execFileSync } from "node:child_process";
import { withPostgres } from "./disposable-postgres.mjs";
const relays = process.argv.includes("--relays");
const audit = relays || process.argv.includes("--audit");
const mail = process.argv.includes("--guest-mail");
const communications = mail || process.argv.includes("--communications");
const services = ["auth", "user", "event", "guest", audit ? "audit" : "notification"];
if (relays) services.push("notification");
if (communications) services.push("invitation");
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
  if (process.env.WGMS_TEST_SETTINGS_CHROME)
    env.WGMS_TEST_CHROME = process.env.WGMS_TEST_SETTINGS_CHROME;
  execFileSync(
    process.execPath,
    [
      "infra/postgres/verify-s4-07.mjs",
      ...(mail
        ? ["--guest-mail"]
        : communications
          ? []
          : [relays ? "--relays" : audit ? "--audit" : "--settings"]),
    ],
    {
      env,
      stdio: "inherit",
      windowsHide: true,
    },
  );
});
