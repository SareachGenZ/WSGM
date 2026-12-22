import assert from "node:assert/strict";
import { withBrowser } from "./browser-fixture.mjs";
import { setTimeout as delay } from "node:timers/promises";

export async function verifySettingsScreens({ webOrigin, loginWeb, evA, api, tok }) {
  const event = "/events/" + evA;
  const read = async (token, path) => (await api(token, "GET", path)).json.data;
  for (const role of ["platformAdminOnly", "ownerA", "viewer"]) {
    await withBrowser(
      webOrigin,
      await loginWeb(role),
      async ({ resize, command, evaluate, waitFor }) => {
        const visit = async (path, text) => {
          await command("Page.navigate", { url: webOrigin + path });
          await waitFor(
            "location.pathname===" +
              JSON.stringify(path) +
              " && document.body?.innerText.includes(" +
              JSON.stringify(text) +
              ")",
          );
          await delay(400);
        };
        const fits = async () =>
          assert.equal(
            await evaluate("document.documentElement.scrollWidth<=innerWidth"),
            true,
            role + " layout",
          );
        await resize(390);
        if (role === "platformAdminOnly") {
          await visit("/admin/settings", "Save defaults");
          await fits();
          await waitFor("document.body.innerText.includes('10 MiB')");
          await evaluate(
            `document.querySelector('select[name=locale]').value='en'; document.querySelector('form[aria-label="Save defaults"]').requestSubmit();true`,
          );
          await waitFor("document.body.innerText.includes('Defaults saved')");
          assert.equal((await read(tok[role], "/admin/settings")).locale, "en");
          console.log("Administrator saved defaults on mobile and read platform policies");
          return;
        }
        await visit("/admin/settings", "Platform settings permission is required");
        assert.equal(
          await evaluate(
            `!!document.querySelector('a[href="/admin/settings"], form[aria-label="Save defaults"]')`,
          ),
          false,
        );
        if (role === "ownerA") {
          await visit("/settings", "Notification preferences");
          await fits();
          await waitFor("!!document.querySelector('[role=switch]')");
          await visit(event, "Save currencies");
          await fits();
          await evaluate(
            `document.querySelector('input[value=USD]').click();document.querySelector('form[aria-label="Gift currencies"]').requestSubmit();true`,
          );
          await waitFor("document.body.innerText.includes('Choose at least one currency')");
          await evaluate(
            `document.querySelector('input[value=KHR]').click();document.querySelector('form[aria-label="Gift currencies"]').requestSubmit();true`,
          );
          await waitFor(
            "performance.getEntriesByType('navigation')[0]?.type==='reload' && document.querySelector('input[value=KHR]')?.checked",
          );
          assert.deepEqual((await read(tok.ownerA, event + "/settings")).allowedCurrencies, [
            "KHR",
          ]);
          console.log("Owner saw personal preferences, rejected empty currencies and saved KHR");
        } else {
          await resize(1280);
          await visit(event, "Wedding details");
          assert.equal(
            await evaluate("document.body.innerText.includes('Gift currencies')"),
            false,
          );
          console.log("Viewer had no platform or wedding settings controls");
        }
      },
    );
  }
}
