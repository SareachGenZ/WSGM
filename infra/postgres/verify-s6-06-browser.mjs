import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { withBrowser } from "./browser-fixture.mjs";
export async function checkVerificationPage(
  webOrigin,
  evA,
  cookie,
  targetReference,
  giftId,
  reviewerCookie,
) {
  await withBrowser(webOrigin, cookie, async ({ command, waitFor, evaluate, resize, signIn }) => {
    await resize(1600);
    await command("Page.navigate", { url: webOrigin + "/events/" + evA + "/verification" });
    await waitFor('document.body?.innerText.includes("Pending queue")');
    for (const width of [1600, 375]) {
      await resize(width);
      await delay(300);
      const [content, overflow, gap] = await evaluate(
        '(()=>{const el=document.querySelector(".verify-view");return [el.offsetWidth,document.documentElement.scrollWidth-innerWidth,el.parentElement.clientWidth-el.offsetWidth]})()',
      );
      console.log("Verification layout", width, { content, overflow, gap });
      assert.ok(content > width * 0.7 && overflow <= 0 && gap <= 80);
    }
    await evaluate(
      '[...document.querySelectorAll(".verify-item")].find(el=>el.innerText.includes(' +
        JSON.stringify(targetReference) +
        ")).click()",
    );
    await waitFor(
      'document.querySelector(".verify-layout section")?.innerText.includes(' +
        JSON.stringify(targetReference) +
        ")",
    );
    await evaluate('document.querySelector(".verify-layout form button[type=submit]").click()');
    await waitFor('document.body.innerText.includes("Decision committed")');
    console.log("PASS WG-S6-06 browser layout, selection and verification commit");
    if (process.env.WGMS_TEST_REPORTING_URL) {
      const { checkReportPage } = await import("./verify-s8-04.mjs");
      await checkReportPage({ command, waitFor, evaluate, resize, webOrigin, evA });
    }
    const { checkCorrectionPage } = await import("./verify-s7-06-browser.mjs");
    await checkCorrectionPage({
      command,
      waitFor,
      evaluate,
      resize,
      signIn,
      reviewerCookie,
      url: webOrigin + "/events/" + evA + "/gifts/" + giftId,
    });
  });
}
