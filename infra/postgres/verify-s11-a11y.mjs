import assert from "node:assert/strict";
import fs from "node:fs";
import { withBrowser } from "./browser-fixture.mjs";

function auditPageInBrowser() {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  function parseColor(str) {
    if (!str || str === "transparent" || str === "rgba(0, 0, 0, 0)") return [0, 0, 0, 0];
    if (!ctx) return null;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "rgba(0, 0, 0, 0)";
    ctx.fillStyle = str;
    ctx.fillRect(0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    return [data[0], data[1], data[2], data[3] / 255];
  }

  function blend(fg, bg) {
    const a = fg[3];
    return [
      fg[0] * a + bg[0] * (1 - a),
      fg[1] * a + bg[1] * (1 - a),
      fg[2] * a + bg[2] * (1 - a),
      1,
    ];
  }

  function luminance([r, g, b]) {
    const [rs, gs, bs] = [r, g, b].map((c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
  }

  function contrastRatio(c1, c2) {
    const l1 = luminance(c1);
    const l2 = luminance(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function effectiveBg(el) {
    const layers = [];
    let cur = el;
    let hasGradientOrImage = false;
    while (cur && cur.nodeType === 1) {
      const style = getComputedStyle(cur);
      if (style.backgroundImage && style.backgroundImage !== "none") {
        hasGradientOrImage = true;
      }
      const bg = parseColor(style.backgroundColor);
      if (bg && bg[3] > 0) layers.push(bg);
      if (bg && bg[3] >= 0.999) break;
      cur = cur.parentElement;
    }
    const isDark =
      document.documentElement.dataset.theme === "dark" ||
      document.documentElement.classList.contains("dark");
    let color = isDark ? [43, 19, 34, 1] : [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i--) {
      color = blend(layers[i], color);
    }
    return { color, hasGradientOrImage };
  }

  function rgbHex([r, g, b]) {
    return (
      "#" +
      [r, g, b]
        .map((v) =>
          Math.max(0, Math.min(255, Math.round(v)))
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")
    );
  }

  function isVisuallyHidden(el) {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 1 && rect.height <= 1) return true;
    const s = getComputedStyle(el);
    return s.clip === "rect(0px, 0px, 0px, 0px)" || s.clipPath === "inset(50%)";
  }

  function isVisible(el) {
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function shortSel(el) {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? "#" + el.id : "";
    const cls =
      typeof el.className === "string" && el.className.trim()
        ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".")
        : "";
    return tag + id + cls;
  }

  function accessibleName(el) {
    const aria = el.getAttribute("aria-label")?.trim();
    if (aria) return aria;
    const labelledBy = el.getAttribute("aria-labelledby")?.trim();
    if (labelledBy) {
      const txt = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.innerText?.trim() || "")
        .join(" ")
        .trim();
      if (txt) return txt;
    }
    if (el.id) {
      const lbl = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (lbl?.textContent?.trim()) return lbl.textContent.trim();
    }
    const wrapLabel = el.closest("label");
    if (wrapLabel?.textContent?.trim()) return wrapLabel.textContent.trim();
    const title = el.getAttribute("title")?.trim();
    if (title) return title;
    const txt = (el.textContent || "").trim();
    if (txt) return txt;
    const imgAlt = el.querySelector("img[alt]")?.getAttribute("alt")?.trim();
    if (imgAlt) return imgAlt;
    return "";
  }

  const lang = document.documentElement.getAttribute("lang") || "";
  const title = document.title || "";
  const hasMain = Boolean(document.querySelector("main, [role='main']"));
  const headings = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")]
    .filter((h) => isVisible(h) && !isVisuallyHidden(h))
    .map((h) => ({ level: Number(h.tagName[1]), text: (h.textContent || "").trim().slice(0, 50) }));
  const headingSkips = [];
  for (let i = 1; i < headings.length; i++) {
    if (headings[i].level > headings[i - 1].level + 1) {
      headingSkips.push({ from: headings[i - 1], to: headings[i] });
    }
  }

  const missingNames = [];
  for (const el of document.querySelectorAll(
    "button, a[href], input:not([type='hidden']), select, textarea",
  )) {
    if (!isVisible(el)) continue;
    if (!accessibleName(el)) {
      missingNames.push({ selector: shortSel(el), outer: el.outerHTML.slice(0, 120) });
    }
  }

  const missingAlt = [];
  for (const img of document.querySelectorAll("img")) {
    if (!isVisible(img)) continue;
    if (!img.hasAttribute("alt")) {
      missingAlt.push({ selector: shortSel(img), src: img.getAttribute("src") || "" });
    }
  }

  const smallTargets = [];
  for (const el of document.querySelectorAll(
    "button, a[href], input:not([type='hidden']), select",
  )) {
    if (!isVisible(el) || isVisuallyHidden(el)) continue;
    if (el.tagName === "A" && el.closest("p, li, small, footer")) continue;
    // Checkboxes/radios wrapped inside a <label> inherit the label's hit target
    const targetEl =
      el.tagName === "INPUT" &&
      (el.type === "checkbox" || el.type === "radio") &&
      el.closest("label")
        ? el.closest("label")
        : el;
    const r = targetEl.getBoundingClientRect();
    if (r.width < 24 || r.height < 24) {
      smallTargets.push({
        selector: shortSel(el),
        name: accessibleName(el).slice(0, 40),
        w: Math.round(r.width),
        h: Math.round(r.height),
      });
    }
  }

  const contrastFailures = [];
  const contrastSamples = [];
  const seenPairs = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const text = (node.nodeValue || "").trim();
    if (!text) continue;
    const el = node.parentElement;
    if (!el || !isVisible(el) || isVisuallyHidden(el)) continue;
    const style = getComputedStyle(el);
    const fgRaw = parseColor(style.color);
    if (!fgRaw || fgRaw[3] === 0) continue;
    const { color: bg, hasGradientOrImage } = effectiveBg(el);
    if (hasGradientOrImage) continue;
    const fg = fgRaw[3] < 1 ? blend(fgRaw, bg) : fgRaw;
    const ratio = contrastRatio(fg, bg);
    const fontSize = parseFloat(style.fontSize) || 16;
    const fontWeight = parseInt(style.fontWeight, 10) || 400;
    const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
    const required = isLarge ? 3.0 : 4.5;
    const pairKey = rgbHex(fg) + "/" + rgbHex(bg) + (isLarge ? "/L" : "/N");
    if (ratio < required) {
      contrastFailures.push({
        selector: shortSel(el),
        text: text.slice(0, 45),
        fg: rgbHex(fg),
        bg: rgbHex(bg),
        fontSize: Math.round(fontSize * 10) / 10,
        weight: fontWeight,
        ratio: Math.round(ratio * 100) / 100,
        required,
      });
    } else if (!seenPairs.has(pairKey) && contrastSamples.length < 8) {
      seenPairs.add(pairKey);
      contrastSamples.push({
        fg: rgbHex(fg),
        bg: rgbHex(bg),
        ratio: Math.round(ratio * 100) / 100,
        text: text.slice(0, 30),
      });
    }
  }

  const overflowPx = Math.round(document.documentElement.scrollWidth - window.innerWidth);

  return {
    pathname: location.pathname,
    lang,
    title,
    hasMain,
    h1Count: headings.filter((h) => h.level === 1).length,
    headings: headings.slice(0, 8),
    headingSkips,
    missingNames,
    missingAlt,
    smallTargets,
    contrastFailures: contrastFailures.slice(0, 30),
    contrastFailureTotal: contrastFailures.length,
    contrastSamples,
    overflowPx,
  };
}

const AUDIT_PAGE_EXPR = `(${auditPageInBrowser.toString()})()`;

async function setTheme(browser, mode) {
  await browser.command("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: mode }],
  });
  await browser.evaluate(`(() => {
    const mode = ${JSON.stringify(mode)};
    localStorage.setItem("wgms-ui-theme", mode);
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
    document.documentElement.classList.toggle("dark", mode === "dark");
    document.querySelectorAll(".workspace").forEach((el) => {
      el.dataset.theme = mode;
      el.style.colorScheme = mode;
    });
  })()`);
}

async function auditRoutes(webOrigin, cookie, routes, executable) {
  const results = [];
  await withBrowser(
    webOrigin,
    cookie,
    async (browser) => {
      for (const theme of ["light", "dark"]) {
        for (const viewport of [
          { name: "desktop", width: 1280, height: 900, mobile: false },
          { name: "mobile", width: 390, height: 844, mobile: true },
        ]) {
          await browser.command("Emulation.setDeviceMetricsOverride", {
            width: viewport.width,
            height: viewport.height,
            deviceScaleFactor: viewport.mobile ? 2 : 1,
            mobile: viewport.mobile,
          });
          for (const route of routes) {
            await browser.command("Page.navigate", { url: webOrigin + route });
            await browser.waitFor(
              `document.readyState === 'complete' && location.pathname === ${JSON.stringify(route)} && [...document.querySelectorAll('h1')].some((h) => h.getBoundingClientRect().height > 1)`,
            );
            await setTheme(browser, theme);
            await new Promise((r) => setTimeout(r, 150));
            const report = await browser.evaluate(AUDIT_PAGE_EXPR);
            results.push({ route, theme, viewport: viewport.name, ...report });
          }
        }
      }
    },
    executable,
  );
  return results;
}

export async function verifyA11y({ webOrigin, evA, webOwnerA, webCollector }) {
  const exe = process.env.WGMS_TEST_A11Y_CHROME || process.env.WGMS_TEST_CHROME;
  assert.ok(exe, "Set WGMS_TEST_CHROME to run WCAG 2.2 AA audit");

  const publicResults = await auditRoutes(webOrigin, "", ["/login", "/forgot-password"], exe);
  const ownerResults = await auditRoutes(
    webOrigin,
    webOwnerA.cookie,
    [
      "/dashboard",
      "/events",
      `/events/${evA}`,
      `/events/${evA}/guests`,
      `/events/${evA}/invitations`,
      `/events/${evA}/verification`,
      `/events/${evA}/reports`,
      "/settings",
    ],
    exe,
  );
  const collectorResults = await auditRoutes(
    webOrigin,
    webCollector.cookie,
    [`/events/${evA}/collection`],
    exe,
  );

  const all = [...publicResults, ...ownerResults, ...collectorResults];
  if (process.env.WGMS_A11Y_REPORT) {
    fs.writeFileSync(process.env.WGMS_A11Y_REPORT, JSON.stringify(all, null, 2), "utf8");
  }

  let totalContrast = 0;
  let totalMissingNames = 0;
  let totalHeadingSkips = 0;
  let totalSmallTargets = 0;
  let totalOverflows = 0;
  let totalMissingLandmarks = 0;

  for (const r of all) {
    totalContrast += r.contrastFailureTotal;
    totalMissingNames += r.missingNames.length;
    totalHeadingSkips += r.headingSkips.length;
    totalSmallTargets += r.smallTargets.length;
    if (r.overflowPx > 1) totalOverflows += 1;
    if (!r.lang || !r.title || !r.hasMain || r.h1Count < 1) totalMissingLandmarks += 1;
  }

  console.log(
    `A11Y_AUDIT_SUMMARY checks=${all.length} landmarks=${totalMissingLandmarks} headingSkips=${totalHeadingSkips} missingNames=${totalMissingNames} contrastFailures=${totalContrast} smallTargets=${totalSmallTargets} overflows=${totalOverflows}`,
  );

  for (const r of all) {
    const issues = [];
    if (!r.lang) issues.push("missing lang");
    if (!r.title) issues.push("missing title");
    if (!r.hasMain) issues.push("missing <main>");
    if (r.h1Count < 1) issues.push("missing <h1>");
    if (r.headingSkips.length) issues.push(`headingSkips=${r.headingSkips.length}`);
    if (r.missingNames.length) issues.push(`missingNames=${r.missingNames.length}`);
    if (r.missingAlt.length) issues.push(`missingAlt=${r.missingAlt.length}`);
    if (r.contrastFailureTotal) issues.push(`contrast=${r.contrastFailureTotal}`);
    if (r.smallTargets.length) issues.push(`smallTargets=${r.smallTargets.length}`);
    if (r.overflowPx > 1) issues.push(`overflow=${r.overflowPx}px`);
    if (issues.length) {
      console.log(`  [${r.theme}/${r.viewport}] ${r.route}: ${issues.join(", ")}`);
    }
  }

  if (process.env.WGMS_A11Y_STRICT === "1") {
    assert.equal(totalMissingLandmarks, 0, "Expected zero landmark/title/lang issues");
    assert.equal(totalHeadingSkips, 0, "Expected zero heading skips");
    assert.equal(totalMissingNames, 0, "Expected zero unnamed controls");
    assert.equal(totalContrast, 0, "Expected zero contrast failures");
    assert.equal(totalSmallTargets, 0, "Expected zero targets below 24x24px");
    assert.equal(totalOverflows, 0, "Expected zero horizontal overflow");
  }
}
