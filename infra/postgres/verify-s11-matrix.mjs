import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { PrismaClient } from "../../apps/gift-service/generated/prisma/index.js";
import { delayedSearch } from "./verify-s11-sessions.mjs";
import { replay } from "./verify-s8-04.mjs";

const { chromium, webkit } = createRequire(join(process.env.WGMS_PLAYWRIGHT_ROOT, "package.json"))(
  "playwright-core",
);

const tablet = process.argv.includes("--tablet");

async function activate(button) {
  if (tablet) await button.tap();
  else await button.click();
}

async function login(page, email, password, path) {
  await page.goto("/login?callbackUrl=" + encodeURIComponent(path), { waitUntil: "networkidle" });
  // Confirm that the interactive form is ready before entering credentials.
  const submit = page.getByRole("button", { name: "Sign in", exact: true });
  // Windows WebKit can dispatch touch events while reporting maxTouchPoints=0.
  if (tablet)
    await submit.evaluate((button) => {
      button.addEventListener(
        "touchstart",
        (event) => {
          window.tabletTouch = event.isTrusted && event.touches.length === 1;
        },
        { once: true },
      );
    });
  await activate(submit);
  if (tablet)
    assert.equal(await page.evaluate(() => window.tabletTouch), true, "Missing sign-in touch");
  await page.getByText("Enter both your email address and password.").waitFor();
  await page.locator("#login-email").fill(email);
  await page.locator("#login-password").fill(password);
  await activate(submit);
  await page.waitForURL((url) => url.pathname === path);
}

async function fits(page) {
  if (tablet) {
    assert.equal(
      await page.evaluate(() => document.documentElement.clientWidth),
      768,
      "Expected tablet layout width",
    );
  }
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "Horizontal overflow on " + new URL(page.url()).pathname.split("/").at(-1),
  );
}

async function switchWedding(page, { owner, password, evA, evB }) {
  await login(page, owner, password, "/events/" + evA + "/guests");
  // The desktop table and mobile cards coexist in the DOM.
  const guest = (name) => page.getByText(name, { exact: true }).filter({ visible: true }).first();
  await guest("Sokha Chanthou").waitFor();
  await fits(page);
  await page.evaluate(delayedSearch("/api/bff/guests/" + evA + "/list", evB));
  const { edit, press, switchTo } = matrixControls(page);
  await edit(page.getByRole("searchbox", { name: /^Search guests/ }), "Sokha");
  await press(page.getByRole("button", { name: "Search", exact: true }));
  await page.waitForFunction(() => typeof window.releaseSearch === "function");
  const destination = "/events/" + evB;
  await switchTo(destination);
  await page.waitForFunction((path) => location.pathname === path, destination);
  await press(page.locator('a[href="' + destination + '/guests"]:visible').first());
  await guest("Confidential Beta Guest").waitFor();
  await page.evaluate(() => window.releaseSearch());
  await page.waitForFunction(() => window.searchReturned === true);
  await page.evaluate(
    () =>
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))),
  );
  assert.equal(
    await page.evaluate(() => window.stale || document.body.innerText.includes("Sokha")),
    false,
  );
  assert.ok(new URL(page.url()).pathname === destination + "/guests", "Guest route changed");
  assert.ok(await guest("Confidential Beta Guest").isVisible());
  await fits(page);
}

async function retryGift(page, { collector, password, evA }, db) {
  await login(page, collector, password, "/events/" + evA + "/gifts/new");
  const { press, edit, chooseUsd } = matrixControls(page);
  await press(page.locator(".gift-guests button").first());
  await chooseUsd(page.getByRole("combobox", { name: "Currency", exact: true }));
  const amount = page.getByRole("textbox", { name: /^Amount/ });
  await edit(amount, "37.25");
  await fits(page);
  const count = () => db.gift.count({ where: { eventId: evA } });
  const before = await count();
  const attempts = [];
  await page.route("**/api/bff/gifts/" + evA + "/list", async (route) => {
    const req = route.request();
    if (req.method() !== "POST") return route.continue();
    const response = await route.fetch();
    const { data } = await response.json();
    attempts.push({
      key: req.headers()["idempotency-key"],
      status: response.status(),
      id: data?.id,
      reference: data?.reference,
    });
    // Lose only the first acknowledgement after the real Web request completes.
    if (attempts.length === 1) return route.abort("failed");
    await route.fulfill({ response });
  });
  await press(page.getByRole("button", { name: "Save gift", exact: true }));
  const warning = page.getByRole("alert").filter({ hasText: "Save not confirmed." });
  await warning.waitFor();
  assert.match(await warning.innerText(), /retry the same gift/i);
  assert.ok(await amount.isDisabled());
  assert.equal(await amount.inputValue(), "37.25");
  assert.equal(attempts[0]?.status, 201);
  assert.ok(attempts[0].id && attempts[0].key);
  assert.equal(await count(), before + 1);
  const retry = page.getByRole("button", { name: "Retry same gift", exact: true });
  await press(retry);
  const receipt = page.getByRole("status").filter({ hasText: "Pending verification" });
  await receipt.waitFor();
  assert.equal(await receipt.count(), 1);
  assert.match(await receipt.innerText(), /37\.25/);
  assert.equal(await warning.count(), 0);
  assert.equal(await retry.count(), 0);
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts[1], attempts[0]);
  assert.equal(await count(), before + 1);
  assert.equal(
    await db.outboxEvent.count({ where: { eventIdScope: evA, aggregateId: attempts[0].id } }),
    1,
  );
  await fits(page);
  assert.ok(attempts[0].reference);
  await receipt.getByText(attempts[0].reference, { exact: true }).waitFor();
  return attempts[0];
}

async function verifyAndExport(page, { owner, password, evA }, db, receipt, expectedCount) {
  const base = "/events/" + evA;
  await login(page, owner, password, base + "/verification");
  await page.locator(".verify-item").first().waitFor();
  await page.getByLabel("Gift reference", { exact: true }).fill(receipt.reference);
  await page.locator(".verify-search button").click();
  await page.locator(".verify-item").filter({ hasText: receipt.reference }).click();
  await page
    .locator(".verify-layout section")
    .filter({ hasText: receipt.reference })
    .first()
    .waitFor();
  await fits(page);
  await activate(page.getByRole("button", { name: "Confirm verification", exact: true }));
  await page
    .getByRole("status")
    .filter({ hasText: "Decision committed" })
    .filter({ hasText: receipt.reference })
    .waitFor();
  const gift = await db.gift.findUniqueOrThrow({ where: { id: receipt.id } });
  assert.equal(gift.status, "VERIFIED");
  assert.equal(gift.eventId, evA);
  assert.equal(await db.giftDecision.count({ where: { giftId: gift.id } }), 1);
  await checkExport(page, evA, expectedCount, (expectedCount - 1) * 3850 + 3725);
}

async function checkExport(page, evA, expectedCount, cents) {
  // The disposable matrix runs without a broker. Project the committed events before reporting.
  await replay(evA);
  await page.goto("/events/" + evA + "/reports");
  await page.locator(".report-filters select[name=status]").selectOption("VERIFIED");
  await page.getByRole("button", { name: "Apply filters", exact: true }).click();
  await page.locator(".report-caption").filter({ hasText: "Verified" }).first().waitFor();
  const total = (cents / 100).toFixed(2);
  await page.locator(".report-breakdown").filter({ hasText: total }).waitFor();
  await fits(page);
  await page.getByRole("button", { name: "Create export", exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download CSV", exact: true }).click(),
  ]);
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  const csv = Buffer.concat(chunks).toString("utf8");
  assert.ok(csv.includes(evA) && csv.includes("Wedding gift summary"));
  assert.ok(csv.includes(`"VERIFIED","CASH","USD","${expectedCount}","${total}"`));
  assert.ok(!csv.includes('"PENDING"'));
}

// Exercise real Tab navigation on desktop Chromium. Locator.press() would focus
// the target directly and mask controls missing from the tab order.
function matrixControls(page) {
  const keyboard =
    page.viewportSize().width === 1280 && page.context().browser().browserType() === chromium;
  async function reach(target, reverse = false) {
    await target.waitFor();
    for (let i = 0; i < 60; i++) {
      if (await target.evaluate((el) => el === document.activeElement)) {
        assert.ok(
          await target.evaluate((el) => {
            const style = getComputedStyle(el);
            return (
              el.matches(":focus-visible") &&
              ((style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) ||
                style.boxShadow !== "none")
            );
          }),
          "Missing keyboard focus indicator on " + target,
        );
        return;
      }
      await page.keyboard.press(reverse ? "Shift+Tab" : "Tab");
    }
    throw Error("Keyboard could not reach " + target);
  }
  return {
    async press(control) {
      if (!keyboard) return activate(control);
      await reach(control);
      await page.keyboard.press("Enter");
    },
    async switchTo(destination) {
      const field = page.getByRole("combobox", { name: "Switch wedding", exact: true });
      if (!keyboard) return field.selectOption(destination);
      // Select Guest Module Beta by native type-ahead, independent of sort order.
      const option = field.locator('option[value="' + destination + '"]');
      await option.waitFor({ state: "attached" });
      assert.equal(await option.textContent(), "Guest Module Beta");
      await reach(field, true);
      await field.evaluate((el, path) => {
        window.switchState = "waiting for key";
        el.addEventListener("keydown", () => (window.switchState = "key received"), { once: true });
        el.addEventListener(
          "change",
          () => {
            window.switchState = el.value === path ? "selected" : "wrong destination";
          },
          { once: true },
        );
      }, destination);
      await page.keyboard.press("g");
      assert.equal(await page.evaluate(() => window.switchState), "selected");
    },
    async chooseUsd(field) {
      if (!keyboard) return field.selectOption("USD");
      await reach(field);
      await page.keyboard.press("u");
      assert.equal(await field.inputValue(), "USD");
    },
    async edit(field, value, reverse = false) {
      if (!keyboard) return field.fill(value);
      await reach(field, reverse);
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.type(value);
      assert.equal(await field.inputValue(), value);
    },
  };
}

async function requestCorrection(page, { owner, password, evA, ownerId }, db, receipt) {
  await login(page, owner, password, "/events/" + evA + "/gifts/" + receipt.id);
  const { edit, press } = matrixControls(page);
  await press(page.getByRole("button", { name: "Request correction", exact: true }));
  const amount = page.getByLabel("Amount", { exact: true });
  await edit(amount, "38.501");
  const reason = page.getByRole("textbox", { name: "Reason for correction", exact: true });
  await edit(reason, "Matrix recount");
  const submit = page.getByRole("button", { name: "Submit request", exact: true });
  await press(submit);
  await page.getByRole("alert").filter({ hasText: "USD allows" }).waitFor();
  const where = { eventId: evA, giftId: receipt.id };
  assert.equal(await db.giftCorrection.count({ where }), 0);
  await edit(amount, "38.50", true);
  await press(submit);
  await page.getByText("independent, authorized reviewer", { exact: false }).first().waitFor();
  assert.equal(await page.getByRole("button", { name: "Approve correction" }).count(), 0);
  const pending = await db.giftCorrection.findFirstOrThrow({
    where,
    include: { base: true, proposed: true },
  });
  assert.equal(pending.requestedBy, ownerId);
  assert.equal(pending.status, "PENDING");
  assert.equal(pending.base.amount.toFixed(2), "37.25");
  assert.equal(pending.proposed.amount.toFixed(2), "38.50");
  const gift = await db.gift.findUniqueOrThrow({ where: { id: receipt.id } });
  assert.equal(gift.effectiveRevisionId, pending.baseRevisionId);
  await fits(page);
}

async function approveCorrection(
  page,
  { reviewer, reviewerId, password, evA },
  db,
  receipt,
  expectedCount,
) {
  await login(page, reviewer, password, "/events/" + evA + "/gifts/" + receipt.id);
  const approve = page.getByRole("button", { name: "Approve correction", exact: true });
  await approve.waitFor();
  for (const label of ["37.25 USD", "38.50 USD", "Matrix recount"])
    await page.getByText(label, { exact: false }).first().waitFor();
  await fits(page);
  await matrixControls(page).press(approve);
  await page.locator(".gift-view h2").filter({ hasText: "38.50 USD" }).first().waitFor();
  const corrections = await db.giftCorrection.findMany({
    where: { eventId: evA, giftId: receipt.id },
    include: { decision: true, base: true },
  });
  assert.equal(corrections.length, 1);
  const [approved] = corrections;
  assert.equal(approved.status, "APPROVED");
  assert.equal(approved.decision.reviewerId, reviewerId);
  assert.notEqual(approved.requestedBy, reviewerId);
  assert.equal(approved.base.amount.toFixed(2), "37.25");
  const gift = await db.gift.findUniqueOrThrow({ where: { id: receipt.id } });
  assert.equal(gift.effectiveRevisionId, approved.proposedRevisionId);
  await checkExport(page, evA, expectedCount, expectedCount * 3850);
}

async function staffRsvp(
  page,
  { owner, password, evA, ownerRequest, ownerId },
  _db,
  _receipt,
  expectedCount,
) {
  const guest = await ownerRequest("POST", "/guests", {
    name: "Matrix Guest " + expectedCount,
    email: "matrix" + expectedCount + "@example.test",
    expectedAttendanceStatus: "ACCEPTED",
  });
  await login(page, owner, password, "/events/" + evA + "/invitations");
  await page.getByRole("button", { name: /New invitation/ }).click();
  await page.locator("select[name=guest]").selectOption(guest.id);
  await activate(page.getByRole("button", { name: "Create draft" }));
  await page.locator('[aria-label="New invitation reference"] code').waitFor();
  await page.getByRole("button", { name: "Dismiss", exact: true }).click();
  const rows = await ownerRequest("GET", "/invitations?guestId=" + guest.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].guestId, guest.id);
  assert.equal(rows[0].deliverySummaryStatus, "DRAFT");
  const path = "/invitations/" + rows[0].id + "/rsvp";
  await page.locator(".mail-controls form select").selectOption("ATTENDING");
  await page.locator("input[name=companions]").fill("1");
  await activate(page.getByRole("button", { name: "Save RSVP" }));
  await page.getByText("2 confirmed attendees", { exact: false }).first().waitFor();
  const saved = await ownerRequest("GET", path);
  assert.equal(saved.response, "ATTENDING");
  assert.equal(saved.companionCount, 1);
  assert.equal(saved.attendeeCount, 2);
  await page.getByRole("button", { name: "Response history" }).click();
  await page.locator(".mail-controls strong").filter({ hasText: "Accepted" }).first().waitFor();
  const history = await ownerRequest("GET", path + "/history");
  assert.equal(history.length, 1);
  assert.equal(history[0].actorId, ownerId);
  assert.equal(history[0].attendeeCount, 2);
  await fits(page);
}

export async function verifyMatrix(ctx) {
  assert.equal(new URL(ctx.webOrigin).hostname, "127.0.0.1");
  const db = new PrismaClient({ datasourceUrl: ctx.giftUrl });
  try {
    let expectedCount = 0;
    const executablePath = process.env.WGMS_MATRIX_EXECUTABLE;
    const channels = executablePath ? ["standalone"] : ["chrome", "msedge"];
    if (process.env.WGMS_TEST_WEBKIT === "1") channels.unshift("webkit");
    for (const channel of channels) {
      const browser =
        channel === "webkit"
          ? await webkit.launch({ headless: true })
          : await chromium.launch(
              executablePath ? { executablePath, headless: true } : { channel, headless: true },
            );
      try {
        for (const width of tablet ? [768] : [1280, 390]) {
          const mobile = width !== 1280;
          let receipt;
          for (const flow of [
            switchWedding,
            retryGift,
            verifyAndExport,
            requestCorrection,
            approveCorrection,
            staffRsvp,
          ]) {
            const page = await browser.newPage({
              baseURL: ctx.webOrigin,
              viewport: { width, height: tablet ? 1024 : mobile ? 844 : 900 },
              isMobile: mobile,
              hasTouch: mobile,
            });
            page.setDefaultTimeout(15000);
            const diagnostics = [];
            page.on("pageerror", (error) => diagnostics.push(error.name));
            page.on("response", (response) => {
              const url = new URL(response.url());
              if (url.pathname.startsWith("/api/auth/") || response.status() >= 400)
                diagnostics.push([response.request().resourceType(), response.status()]);
            });
            try {
              const result = await flow(page, ctx, db, receipt, expectedCount + 1);
              if (flow === retryGift) receipt = result;
              console.log("PASS WG-S11-04", channel, browser.version(), width, flow.name);
            } catch (error) {
              console.error(
                "Error in",
                channel,
                width,
                flow.name,
                JSON.stringify(diagnostics.slice(-10)),
              );
              throw error;
            } finally {
              await page.close();
            }
          }
          expectedCount++;
        }
      } finally {
        await browser.close();
      }
    }
  } finally {
    await db.$disconnect();
  }
}
