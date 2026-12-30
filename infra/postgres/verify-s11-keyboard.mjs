import assert from "node:assert/strict";
import { downloadedFile, downloadedSummary, withBrowser } from "./browser-fixture.mjs";
import { keyboard } from "./keyboard-fixture.mjs";
import { replay } from "./verify-s8-04.mjs";

async function checkSummary(profile, eventId, format) {
  if (format === "CSV") {
    const csv = await downloadedSummary(profile, eventId);
    assert.ok(csv.includes('"VERIFIED","CASH","USD","1","37.25"'));
    assert.ok(!csv.includes('"PENDING"'));
    return;
  }
  const file = await downloadedFile(
    profile,
    new RegExp(`^gift-summary-[a-f0-9-]{36}\\.${format.toLowerCase()}$`),
  );
  // Reporting writes uncompressed worksheet XML and plain PDF text streams.
  const content = file.toString("utf8");
  assert.ok(content.includes(eventId) && content.includes("Wedding gift summary"));
  assert.ok(!content.includes("PENDING"));
  if (format === "XLSX") {
    assert.equal(file.readUInt32LE(), 0x04034b50);
    assert.equal(file.readUInt32LE(file.length - 22), 0x06054b50);
    const rows = content.match(/<row\b[^>]*>.*?<\/row>/g) ?? [];
    const cells = rows.map((row) =>
      Array.from(row.matchAll(/<t\b[^>]*>(.*?)<\/t>/g), (match) => match[1]),
    );
    assert.equal(
      cells.filter((row) => row.slice(1, 6).join(" ") === "VERIFIED CASH USD 1 37.25").length,
      1,
    );
  } else {
    assert.ok(content.startsWith("%PDF-") && content.trimEnd().endsWith("%%EOF"));
    assert.equal(content.match(/\bVERIFIED +CASH +USD +1 +37\.25\b/g)?.length, 1);
  }
}

export async function verifyGiftKeyboard(webOrigin, eventId, collector, owner) {
  const base = "/events/" + eventId;
  async function run(user, path, workflow) {
    return withBrowser(
      webOrigin,
      user.cookie,
      async (browser) => {
        const { command, evaluate, waitFor, resize } = browser;
        const { key, tabTo, enter, choose } = keyboard(browser);
        await resize(1280);
        await command("Page.navigate", { url: webOrigin + base + path });
        await workflow({
          command,
          evaluate,
          waitFor,
          key,
          tabTo,
          enter,
          choose,
          profile: browser.profile,
        });
      },
      process.env.WGMS_TEST_KEYBOARD_CHROME,
    );
  }

  let reference;
  await run(
    collector,
    "/gifts/new",
    async ({ command, evaluate, waitFor, tabTo, enter, choose }) => {
      await waitFor("!!document.querySelector('.gift-guests button')");
      await tabTo('input[aria-label="Find guest"]');
      await command("Input.insertText", { text: "Sokha" });
      await enter(".gift-search button", "Search");
      await waitFor("document.querySelector('.gift-guests button')?.innerText.includes('Sokha')");
      await enter(".gift-guests button", "Sokha");
      await waitFor("document.body.innerText.includes('Change guest')");
      await tabTo("select[name=sessionId]");
      assert.equal(
        await evaluate("document.activeElement.selectedOptions[0].text"),
        "Welcome desk",
      );
      await choose("select[name=currency]", "USD", "Currency");
      await tabTo("input[name=value]");
      assert.ok(await evaluate("document.activeElement.labels[0].textContent.includes('Amount')"));
      await command("Input.insertText", { text: "37.25" });
      await enter(".gift-submit button[type=submit]", "Save gift");
      await waitFor("document.body.innerText.includes('Pending verification')");
      const receipt = await evaluate(
        "[...document.querySelectorAll('section[role=status] p')].map(p=>p.innerText)",
      );
      assert.match(receipt[0], /37\.25/);
      reference = receipt[1];
      assert.ok(reference);
      console.log(
        "PASS AT-19 collector selected a guest and recorded a pending USD gift by keyboard",
      );
    },
  );

  await run(
    owner,
    "/verification",
    async ({ command, evaluate, waitFor, key, tabTo, enter, choose, profile }) => {
      await waitFor("!!document.querySelector('.verify-item')");
      await tabTo('input[aria-label="Gift reference"]');
      await command("Input.insertText", { text: reference });
      await enter(".verify-search button", "Search");
      await waitFor(
        "document.querySelectorAll('.verify-item').length===1 && document.querySelector('.verify-item').innerText.includes(" +
          JSON.stringify(reference) +
          ")",
      );
      await enter(".verify-item", reference);
      await waitFor("!!document.querySelector('.verify-layout form button[type=submit]')");
      assert.ok(
        await evaluate(
          "document.querySelector('.verify-layout section').innerText.includes(" +
            JSON.stringify(reference) +
            ")",
        ),
      );
      await enter(".verify-layout form button[type=submit]", "Confirm verification");
      await waitFor(
        "document.body.innerText.includes('Decision committed') && document.body.innerText.includes(" +
          JSON.stringify(reference) +
          ")",
      );
      console.log("PASS AT-19 independent owner found and verified the same gift by keyboard");
      await replay(eventId);
      await enter('a[href="' + base + '/reports"]', "Reports");
      const allRecords =
        "document.querySelector('.report-caption')?.innerText.includes('All records')";
      const alert = "document.querySelector('.report-filters [role=alert]')";
      const guest = ".report-filters input[name=guestId]";
      const apply = () => enter(".report-filters button.wedding-primary", "Apply filters");
      await waitFor(allRecords);
      await choose(".report-filters select[name=status]", "VERIFIED", "Status");
      await choose(".report-filters select[name=currency]", "USD", "Currency");
      await enter(".report-filters summary", "Category, guest and collector");
      await tabTo(guest);
      assert.ok(
        await evaluate("document.activeElement.labels[0].textContent.includes('Guest ID')"),
      );
      await command("Input.insertText", { text: "x" });
      await apply();
      await waitFor(alert + "?.innerText.includes('use complete IDs')");
      assert.ok(await evaluate(allRecords), "Invalid filters changed the applied report");
      await tabTo(guest, true);
      assert.equal(await evaluate("document.activeElement.value"), "x");
      await key("End", 35);
      await key("Backspace", 8);
      assert.equal(await evaluate("document.activeElement.value"), "");
      await apply();
      await waitFor("document.querySelector('.report-caption')?.innerText.includes('Verified')");
      await waitFor("document.querySelector('.report-caption')?.innerText.includes('USD')");
      assert.ok(await evaluate("!" + alert));
      console.log("PASS AT-19 invalid guest ID rejected and corrected by keyboard");
      assert.ok(
        await evaluate("document.querySelector('.report-breakdown').innerText.includes('37.25')"),
      );
      await command("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: profile });
      for (const format of ["CSV", "XLSX", "PDF"]) {
        await choose(".report-export select", format, "File format");
        await enter(".report-export button.wedding-primary", "Create export");
        await waitFor(
          `document.querySelector('.export-status')?.innerText.includes('Download ${format}')`,
        );
        await enter(".export-status button", "Download " + format);
        await waitFor(
          "document.querySelector('.export-status')?.innerText.includes('Download started.')",
        );
        await checkSummary(profile, eventId, format);
        console.log("PASS AT-19 keyboard filtered", format, "with one verified USD gift");
      }
      const reset = ".report-filters button[type=reset]";
      await tabTo(reset, true);
      await enter(reset, "Reset");
      await waitFor(allRecords);
      for (const name of ["status", "currency", "guestId"]) {
        assert.equal(
          await evaluate(`document.querySelector('.report-filters [name=${name}]').value`),
          "",
        );
      }
      assert.ok(await evaluate("!" + alert));
      assert.ok(await evaluate("!document.querySelector('.export-status button')"));
      console.log("PASS AT-19 keyboard reset restored all records and cleared filtered download");
    },
  );
}
