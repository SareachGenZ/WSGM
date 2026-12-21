import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import test from "node:test";
import { AppModule } from "../../apps/reporting-service/dist/app.module.js";

const require = createRequire(
  new URL("../../apps/reporting-service/package.json", import.meta.url),
);
const { NestFactory } = require("@nestjs/core");

test("private Reporting metrics on loopback require the monitoring credential", async () => {
  const key = randomUUID();
  const previous = process.env;
  process.env = { NODE_ENV: "test", REPORTING_MONITOR_TOKEN: key };
  try {
    const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    try {
      await app.listen(0, "127.0.0.1");
      const endpoint = (await app.getUrl()) + "/metrics";
      assert.equal((await fetch(endpoint)).status, 404);
      const response = await fetch(endpoint, { headers: { authorization: "Bearer " + key } });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.match(response.headers.get("content-type"), /^text\/plain/);
      const text = await response.text();
      assert.match(text, /wgms_reporting_stale_total 0\n/);
      assert.ok(!text.includes(key));
    } finally {
      await app.close();
    }
  } finally {
    process.env = previous;
  }
});
