import assert from "node:assert/strict";
import { downloadedCsv, withBrowser } from "./browser-fixture.mjs";
import { keyboard } from "./keyboard-fixture.mjs";

export async function verifyGuestCsv({ webOrigin, evA, webOwnerA, guestPrisma }) {
  const rows = [
    ["CSV Alpha", "=1+1", "'=1+1"],
    ["CSV Beta", "+42", "'+42"],
    ["CSV Gamma", "-42", "'-42"],
    ["CSV Delta", "@example", "'@example"],
    ["CSV Epsilon", 'សួស្តី, "guest"', '"សួស្តី, ""guest"""'],
  ];
  const text = [
    "name,email,notes",
    ...rows.map(([name, note]) => name + ',,"' + note.replaceAll('"', '""') + '"'),
    ",missing@example.test,No name",
    "CSV Invalid,not-an-email,Invalid address",
  ].join("\n");
  const count = () => guestPrisma.guest.count({ where: { eventId: evA } });
  const before = await count();
  await withBrowser(
    webOrigin,
    webOwnerA.cookie,
    async (browser) => {
      const { command, evaluate, waitFor, resize, profile } = browser;
      const { tabTo, choose, enter } = keyboard(browser);
      const panel = 'section[aria-label="Guest CSV import"]';
      const click = async (label) => {
        const button = `[...document.querySelectorAll('button')].find(b=>b.innerText===${JSON.stringify(label)} && !b.disabled)`;
        await waitFor("!!" + button);
        await evaluate(button + ".click()");
      };
      const visible = (label) =>
        waitFor("document.body.innerText.includes(" + JSON.stringify(label) + ")");
      // The last job's errors can remain on screen during the next preview.
      const checkRows = async (preview, atomic) => {
        const heading = preview ? "Status" : "Outcome";
        const table = `[...document.querySelectorAll('${panel} table')].find(t=>t.rows[0].cells[1].innerText==='${heading}')`;
        await waitFor(`${table}?.tBodies[0].rows.length===${preview || atomic ? 7 : 2}`);
        const errors = await evaluate(`[...${table}.tBodies[0].rows].map(r=>
          [r.cells[0].innerText,r.cells[${preview ? 1 : 2}].innerText])`);
        assert.deepEqual(errors.slice(-2), [
          ["Row 7", "MISSING_REQUIRED_NAME"],
          ["Row 8", "INVALID_EMAIL"],
        ]);
        if (preview || atomic) {
          assert.deepEqual(
            errors.slice(0, 5),
            rows.map((_, i) => [
              "Row " + (i + 2),
              preview ? "Valid" : "ROLLED_BACK_ALL_OR_NOTHING",
            ]),
          );
        }
      };
      await resize(1280);
      await command("Page.navigate", { url: webOrigin + "/events/" + evA + "/guests" });
      await click("Import CSV");
      await visible("Import guests from CSV");
      assert.equal(
        await evaluate(`document.querySelector('${panel} select').value`),
        "PARTIAL_SUCCESS",
      );
      for (const atomic of [true, false]) {
        await choose(
          panel + " select",
          atomic ? "ALL_OR_NOTHING" : "PARTIAL_SUCCESS",
          "Import policy",
        );
        await tabTo(panel + " textarea");
        await command("Input.insertText", { text });
        await enter(
          panel + " .wedding-actions button.wedding-secondary",
          "Preview & validate rows",
        );
        await visible("Preview summary");
        await visible("Valid: 5");
        await visible("Invalid: 2");
        await checkRows(true, atomic);
        assert.equal(await count(), before);
        await enter(panel + " .wedding-actions button.wedding-primary", "Start guest import");
        await visible(
          atomic ? "Import FAILED (ALL_OR_NOTHING)" : "Import PARTIAL SUCCESS (PARTIAL_SUCCESS)",
        );
        await visible(atomic ? "Imported 0 of 7 rows" : "Imported 5 of 7 rows");
        await visible("Import row errors");
        await checkRows(false, atomic);
        assert.equal(await count(), before + (atomic ? 0 : 5));
      }
      console.log(
        "PASS AT-10 browser preview, row errors, all-or-nothing rollback and default partial import",
      );
      await command("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: profile });
      await click("Export filtered CSV");
      const csv = await downloadedCsv(profile, /^guests-[a-f0-9]{8}\.csv$/);
      assert.ok(csv.startsWith("\uFEFFid,name,"));
      assert.ok(
        !csv.includes("CSV Invalid") &&
          !csv.includes("missing@example.test") &&
          !csv.includes("Confidential Beta Guest"),
      );
      const lines = csv.trimEnd().split("\r\n");
      assert.equal(lines.length, before + rows.length + 1);
      for (const [name, note, expected] of rows) {
        const guest = await guestPrisma.guest.findFirstOrThrow({ where: { eventId: evA, name } });
        assert.equal(guest.notes, note);
        const line = lines.find((l) => l.startsWith(guest.id + "," + name + ","));
        assert.ok(line?.includes("," + expected + ",,"), "Unexpected exported notes for " + name);
      }
      console.log(
        "PASS AT-10 Chrome CSV download neutralized = + - @ and preserved Khmer, commas and quotes",
      );
    },
    process.env.WGMS_TEST_CSV_CHROME,
  );
}
