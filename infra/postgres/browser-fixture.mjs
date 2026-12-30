import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

export async function downloadedSummary(profile, eventId) {
  const csv = await downloadedCsv(profile, /^gift-summary-[a-f0-9-]{36}\.csv$/);
  assert.ok(csv.includes(eventId) && csv.includes("Wedding gift summary"));
  return csv;
}

export async function downloadedCsv(profile, pattern) {
  return (await downloadedFile(profile, pattern)).toString("utf8");
}

export async function downloadedFile(profile, pattern) {
  for (let i = 0; i < 60; i++) {
    const name = (await readdir(profile)).find((entry) => pattern.test(entry));
    if (name) {
      return readFile(join(profile, name));
    }
    await delay(100);
  }
  assert.fail("Missing browser download matching " + pattern);
}

// Optional local smoke test. Use an isolated profile with the synthetic fixture only.
export async function withBrowser(
  webOrigin,
  cookie,
  run,
  executable = process.env.WGMS_TEST_CHROME,
) {
  assert.equal(new URL(webOrigin).hostname, "127.0.0.1");
  const profile = await mkdtemp(join(tmpdir(), "wgms-browser-"));
  const chrome = spawn(
    executable,
    [
      "--headless=new",
      "--disable-background-networking",
      "--host-resolver-rules=MAP storage.googleapis.com ~NOTFOUND",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      "--user-data-dir=" + profile,
      "about:blank",
    ],
    { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
  );
  let ws;
  try {
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("Browser startup timed out")), 10000);
      chrome.once("error", reject);
      chrome.stderr.on("data", (chunk) => {
        const match = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(String(chunk));
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      });
    });
    const pages = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
    ws = new WebSocket(pages.find((p) => p.type === "page").webSocketDebuggerUrl);
    await once(ws, "open");
    let id = 0;
    function command(method, params = {}) {
      return new Promise((resolve, reject) => {
        const seq = ++id;
        const timer = setTimeout(() => reject(Error(method + " timed out")), 6000);
        function receive(e) {
          const msg = JSON.parse(e.data);
          if (msg.id !== seq) return;
          clearTimeout(timer);
          ws.removeEventListener("message", receive);
          if (msg.error) reject(Error(method + " failed"));
          else resolve(msg.result);
        }
        ws.addEventListener("message", receive);
        ws.send(JSON.stringify({ id: seq, method, params }));
      });
    }
    async function evaluate(expression) {
      const { result, exceptionDetails } = await command("Runtime.evaluate", {
        expression,
        returnByValue: true,
      });
      assert.ok(!exceptionDetails, expression);
      return result.value;
    }
    async function waitFor(expression) {
      for (let i = 0; i < 80; i++) {
        if (await evaluate(expression)) return;
        await delay(125);
      }
      throw Error("Missing " + expression);
    }
    async function signIn(cookie) {
      for (const pair of cookie.split(/; */)) {
        const idx = pair.indexOf("=");
        assert.ok(
          (
            await command("Network.setCookie", {
              name: pair.slice(0, idx),
              value: pair.slice(idx + 1),
              url: webOrigin,
              httpOnly: true,
            })
          ).success,
        );
      }
    }
    if (cookie) await signIn(cookie);
    const resize = (width) =>
      command("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
    await run({ command, waitFor, evaluate, resize, signIn, ws, profile });
  } finally {
    ws?.close();
    if (chrome.exitCode === null && chrome.pid) {
      const exited = once(chrome, "exit");
      chrome.kill();
      await exited;
    }
    await rm(profile, { force: true, recursive: true, maxRetries: 5, retryDelay: 200 });
  }
}
