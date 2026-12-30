import assert from "node:assert/strict";
import { withBrowser } from "./browser-fixture.mjs";
import { keyboard } from "./keyboard-fixture.mjs";

export async function verifyAccountKeyboard({
  webOrigin,
  evA,
  guestId,
  email,
  password,
  api,
  token,
}) {
  const path = "/events/" + evA + "/invitations";
  async function read(url) {
    const result = await api(token, "GET", url);
    assert.equal(result.status, 200);
    return result.json.data;
  }
  await withBrowser(
    webOrigin,
    null,
    async (browser) => {
      const { command, waitFor, resize } = browser;
      const { tabTo, enter, choose, key } = keyboard(browser);
      await resize(1280);
      await command("Page.navigate", { url: webOrigin + "/login?callbackUrl=/settings" });
      await waitFor("document.readyState==='complete' && !!document.querySelector('#login-email')");
      await enter("form button[type=submit]", "Sign in");
      await waitFor(
        `document.querySelector('[role="alert"]')?.innerText.includes('Enter both your email address and password.')`,
      );
      await tabTo("#login-email");
      assert.ok(
        await browser.evaluate(
          "document.activeElement.labels[0]?.innerText.includes('Email address')",
        ),
      );
      await command("Input.insertText", { text: email });
      await tabTo("#login-password");
      assert.ok(
        await browser.evaluate("document.activeElement.labels[0]?.innerText.includes('Password')"),
      );
      // Exercise visibility while the field is empty, then return to it by keyboard.
      const passwordType = "document.querySelector('#login-password').type";
      assert.equal(await browser.evaluate(passwordType), "password");
      await tabTo('button[aria-label="Show password"]');
      await key("Enter", 13);
      await waitFor(
        `document.activeElement.matches('button[aria-label="Hide password"]') && ${passwordType} === 'text'`,
      );
      await key("Enter", 13);
      await waitFor(
        `document.activeElement.matches('button[aria-label="Show password"]') && ${passwordType} === 'password'`,
      );
      await key("Tab", 9, 8);
      assert.equal(await browser.evaluate("document.activeElement.id"), "login-password");
      await command("Input.insertText", { text: password });
      await enter("form button[type=submit]", "Sign in");
      await waitFor(
        "location.pathname==='/settings' || document.body.innerText.includes('Invalid email') || location.pathname==='/dashboard'",
      );
      assert.equal(await browser.evaluate("location.pathname"), "/settings");
      const form = 'form[aria-label="Save preferences"]';
      await choose(form + " select[name=theme]", "dark", "Theme");
      await enter(form + " button", "Save preferences");
      await waitFor("!!document.querySelector('select[name=theme] option[value=dark][selected]')");
      assert.equal((await read("/me/preferences")).theme, "dark");
      console.log("PASS keyboard login and personal preferences");

      await command("Page.navigate", { url: webOrigin + path });
      await enter("header button.wedding-primary[aria-expanded]", "New invitation");
      await choose("select[name=guest]", guestId, "Guest");
      await enter("form:has(select[name=guest]) button.wedding-primary", "Create draft");
      await waitFor(`!!document.querySelector('[aria-label="New invitation reference"] code')`);
      await enter('[aria-label="New invitation reference"] button', "Dismiss");
      await waitFor(`!document.querySelector('[aria-label="New invitation reference"]')`);
      // Check the first keystroke before tabTo can hide a jump to the top of the page.
      const filter = 'select[aria-label="Filter by RSVP"]';
      const refresh = ".wedding-filters button";
      assert.equal(
        await browser.evaluate("document.activeElement === document.body"),
        false,
        "AT-19 Dismiss must not leave focus on document.body",
      );
      async function expectFocus(selector) {
        assert.ok(
          await browser.evaluate(`document.activeElement.matches(${JSON.stringify(selector)})`),
          "Unexpected focus after dismissing the invitation, expected " + selector,
        );
        await tabTo(selector);
      }
      await expectFocus(filter);
      await key("Tab", 9);
      await expectFocus(refresh);
      await key("Tab", 9, 8);
      await expectFocus(filter);
      console.log("PASS invitation preview dismissal and RSVP filter keyboard order");
      const rows = await read(path + "?guestId=" + guestId);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].guestId, guestId);
      assert.equal(rows[0].deliverySummaryStatus, "DRAFT");
      console.log("PASS keyboard invitation draft");

      await choose(".mail-controls form select", "ATTENDING", "Guest response");
      await tabTo("input[name=companions]");
      await key("ArrowUp", 38);
      await enter(".mail-controls form button", "Save RSVP");
      await waitFor("document.body.innerText.includes('2 confirmed attendees')");
      const answer = await read(path + "/" + rows[0].id + "/rsvp");
      assert.equal(answer.response, "ATTENDING");
      assert.equal(answer.companionCount, 1);
      assert.equal(answer.attendeeCount, 2);
      console.log("PASS keyboard staff RSVP and confirmed attendee count");
    },
    process.env.WGMS_TEST_ACCOUNT_CHROME,
  );
}
