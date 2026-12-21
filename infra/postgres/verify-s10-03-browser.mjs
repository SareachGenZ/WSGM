import assert from "node:assert/strict";
import { join } from "node:path";
import { writeFile, readFile, readdir } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { withBrowser } from "./browser-fixture.mjs";
import { PrismaClient } from "../../apps/gift-service/generated/prisma/index.js";

export async function checkFilePages({ webOrigin, evA, webOwnerA, webCollector, files }) {
  await withBrowser(
    webOrigin,
    webOwnerA.cookie,
    async ({ ws, command, waitFor, evaluate, resize, signIn, profile }) => {
      const base = webOrigin + "/events/" + evA;
      const png = join(profile, "fixture.png");
      await writeFile(png, files.bytes, { flag: "wx" });
      await command("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: profile });
      // The browser cannot resolve the provider hostname. Fulfil fixture PUTs locally.
      let uploads = 0,
        failed,
        failNextPut = false;
      async function intercept({ requestId, request }) {
        const url = new URL(request.url);
        assert.match(url.pathname, /^\/private-fixture\/uploads\/[a-f0-9-]{36}$/);
        assert.ok(url.searchParams.has("X-Goog-Signature"));
        if (request.method === "PUT") {
          const headers = new Headers(request.headers);
          assert.equal(headers.get("content-type"), "image/png");
          assert.equal(headers.get("x-goog-if-generation-match"), "0");
          assert.equal(headers.has("authorization"), false);
          assert.equal(headers.has("cookie"), false);
          if (failNextPut) {
            failNextPut = false;
            await command("Fetch.failRequest", { requestId, errorReason: "Failed" });
            return;
          }
          await files.receivePhoto(url.pathname.split("/").at(-1));
          uploads++;
        } else assert.equal(request.method, "OPTIONS");
        await command("Fetch.fulfillRequest", {
          requestId,
          responseCode: 200,
          responseHeaders: [
            { name: "Access-Control-Allow-Origin", value: webOrigin },
            { name: "Access-Control-Allow-Methods", value: "PUT" },
            {
              name: "Access-Control-Allow-Headers",
              value: "content-type,x-goog-if-generation-match",
            },
          ],
          body: "",
        });
      }
      ws.addEventListener("message", (e) => {
        const msg = JSON.parse(e.data);
        if (msg.method === "Fetch.requestPaused")
          intercept(msg.params).catch((error) => {
            failed = error;
          });
      });
      await command("Fetch.enable", {
        patterns: [{ urlPattern: "https://storage.googleapis.com/*" }],
      });
      const go = (url) => command("Page.navigate", { url });
      const click = async (label) => {
        const target =
          '[...document.querySelectorAll("button:enabled")].find(b=>b.innerText.trim()===' +
          JSON.stringify(label) +
          ")";
        await waitFor("!!" + target);
        await evaluate(target + ".click()");
      };
      const attach = async () => {
        await waitFor('!!document.querySelector("input[type=file]")');
        const { root } = await command("DOM.getDocument");
        const { nodeId } = await command("DOM.querySelector", {
          nodeId: root.nodeId,
          selector: "input[type=file]",
        });
        await command("DOM.setFileInputFiles", { nodeId, files: [png] });
      };
      const preview = async (alt) => {
        await waitFor(
          "document.querySelector(" +
            JSON.stringify('img[alt="' + alt + '"]') +
            ")?.naturalWidth===1",
        );
        assert.ok(
          await evaluate("document.documentElement.scrollWidth<=innerWidth"),
          "Photo layout overflow",
        );
      };
      const db = new PrismaClient({ datasourceUrl: process.env.WGMS_TEST_GIFT_URL });
      const count = () => db.gift.count({ where: { eventId: evA } });
      try {
        await resize(1440);
        await go(base + "/reports");
        await click("Create export");
        await click("Download CSV");
        await waitFor('document.body.innerText.includes("Download started.")');
        let name;
        for (let i = 0; i < 60 && !name; i++) {
          name = (await readdir(profile)).find((entry) =>
            /^gift-summary-[a-f0-9-]{36}\.csv$/.test(entry),
          );
          if (!name) await delay(100);
        }
        assert.ok(name, "Missing browser CSV download");
        const csv = await readFile(join(profile, name), "utf8");
        assert.ok(csv.includes(evA) && csv.includes("Wedding gift summary"));
        console.log("PASS browser CSV creation and downloaded event scope");
        await go(base);
        await attach();
        await click("Upload photo");
        await preview("Wedding photo");
        await click("Set as cover");
        await waitFor('document.body.innerText.includes("Remove cover")');
        await resize(375);
        await go(base);
        await waitFor('document.body?.innerText.includes("Remove cover")');
        await preview("Wedding photo");
        await click("Remove cover");
        await waitFor('document.body.innerText.includes("Cover removed.")');
        console.log("PASS wedding photo upload, preview, cover selection and removal");
        await signIn(webCollector.cookie);
        await go(base + "/gifts/new");
        await waitFor('!!document.querySelector(".gift-guests button")');
        await evaluate('document.querySelector(".gift-guests button").click()');
        await click("Physical gift");
        await waitFor('!!document.querySelector("input[name=description]")');
        await evaluate('document.querySelector("input[name=description]").focus()');
        await command("Input.insertText", { text: "Synthetic photo gift" });
        await attach();
        const before = await count();
        failNextPut = true;
        await click("Save gift");
        await waitFor('document.body.innerText.includes("The gift was not submitted")');
        assert.equal(await count(), before);
        await click("Save gift");
        await waitFor('document.body.innerText.includes("View gift")');
        assert.equal(await count(), before + 1);
        const target = await evaluate(
          '[...document.links].find(a=>a.innerText.trim()==="View gift").href',
        );
        assert.ok(target.startsWith(base + "/gifts/"));
        await go(target);
        await waitFor(
          'document.querySelector("dl.gift-grid")?.innerText.includes("Synthetic photo gift")',
        );
        assert.equal(await evaluate("!!document.querySelector(\"img[alt^='Gift photo']\")"), false);
        await signIn(webOwnerA.cookie);
        await go(target);
        await preview("Gift photo 1");
        assert.ok(await evaluate('document.body.innerText.includes("Synthetic photo gift")'));
        assert.equal(uploads, 2);
        console.log(
          "PASS upload failure, one gift on retry, collector restriction and owner preview on mobile",
        );
      } catch (error) {
        if (failed) throw failed;
        throw error;
      } finally {
        await db.$disconnect();
      }
    },
    process.env.WGMS_TEST_FILE_CHROME,
  );
}
