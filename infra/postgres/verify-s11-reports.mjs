import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { PrismaClient as Reporting } from "../../apps/reporting-service/generated/prisma/index.js";
import { withBrowser } from "./browser-fixture.mjs";
import { keyboard } from "./keyboard-fixture.mjs";

export async function verifyDelayedReport({
  chrome,
  webOrigin,
  evA,
  webOwnerA,
  delayed,
  request,
  replay,
}) {
  assert.deepEqual(delayed.verifiedCash, { USD: "12.50", KHR: "0" });
  assert.ok(delayed.freshness.lastGiftAppliedAt);
  await withBrowser(
    webOrigin,
    webOwnerA.cookie,
    async (browser) => {
      const { command, waitFor, resize } = browser;
      await resize(1280);
      await command("Page.navigate", { url: webOrigin + "/events/" + evA + "/reports" });
      const create =
        "[...document.querySelectorAll('button')].find(b=>b.innerText==='Create export')";
      await waitFor(
        `document.querySelector('.report-fresh[role=alert]')?.innerText.includes('Exports are paused') && ${create}?.disabled===true`,
      );
      console.log(
        "PASS AT-16 delayed KHR verification flagged on populated report, export disabled",
      );

      // Submit directly through the signed-in BFF to exercise the worker independently of the UI.
      const path = "reports/" + evA + "/exports";
      const { jobId } = await request(
        path,
        webOwnerA,
        {
          reportType: "SUMMARY",
          timezone: delayed.timezone,
          format: "CSV",
          filters: { status: "VERIFIED" },
        },
        202,
      );
      const db = new Reporting({ datasourceUrl: process.env.WGMS_TEST_REPORTING_URL });
      try {
        let job;
        for (let i = 0; i < 80; i++) {
          job = await db.reportJob.findUniqueOrThrow({
            where: { id: jobId },
            include: { artifact: true, snapshot: true },
          });
          if (job.status === "FAILED" || job.status === "SUCCEEDED") break;
          await delay(150);
        }
        assert.equal(job.status, "FAILED");
        assert.equal(job.errorCode, "STALE_REPORT");
        assert.equal(job.artifact, null);
        assert.equal(job.snapshot, null);
        assert.equal(job.fileId, null);
        console.log("PASS AT-16 worker rejected stale export without snapshot or file");
      } finally {
        await db.$disconnect();
      }
      await replay(evA);
      await keyboard(browser).enter(".report-actions button.wedding-secondary", "Refresh");
      await waitFor(
        `document.querySelector('.report-fresh[role=status]')?.innerText.includes('totals match the ledger') && ${create}?.disabled===false`,
      );
      console.log("PASS AT-16 refresh restored export availability after replay");
    },
    chrome,
  );
}
