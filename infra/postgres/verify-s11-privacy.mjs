import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { finished } from "node:stream/promises";

export async function verifyPrivacy({
  spawned,
  api,
  token,
  webOrigin,
  webCollector,
  evA,
  submission,
}) {
  const email = "at21-guest@example.test";
  const name = "SyntheticGuestAT21";
  const secret = "synthetic-secret-" + randomUUID();
  const amount = "7836.49";
  const cookies = webCollector.cookie
    .split(/; */)
    .map((pair) => pair.slice(pair.indexOf("=") + 1))
    .filter((value) => value.length > 20);
  assert.ok(cookies.length && token);
  const markers = [name, email, secret, amount, submission.giftId, token, ...cookies];
  const containsPrivate = (text) =>
    markers.some((value) => text.includes(value) || text.includes(encodeURIComponent(value)));
  // Check each pipe through shutdown, including markers split between chunks.
  // Retain only a short overlap and never print the matching text.
  const overlap = Math.max(...markers.map((value) => encodeURIComponent(value).length));
  const leaks = new Set();
  const streams = spawned.flatMap(({ name, child }) =>
    [child.stdout, child.stderr].map((stream) => {
      let tail = "";
      stream.on("data", (chunk) => {
        const text = tail + chunk.toString();
        if (containsPrivate(text)) leaks.add(name);
        tail = text.slice(-overlap);
      });
      return stream;
    }),
  );
  const body = { ...submission.draft, amount, notes: [name, email, secret].join(" ") };
  for (const [payload, key, status] of [
    [{ ...body, amount: amount + "1" }, randomUUID(), 422],
    [body, submission.key, 409],
  ]) {
    const headers = { "idempotency-key": key };
    const gateway = await api(token, "POST", "/events/" + evA + "/gifts", payload, headers);
    const web = await fetch(webOrigin + "/api/bff/gifts/" + evA + "/list", {
      method: "POST",
      headers: {
        ...headers,
        origin: webOrigin,
        cookie: webCollector.cookie,
        "x-wgms-partition": webCollector.partition,
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    for (const [layer, response, text] of [
      ["Gateway", gateway, gateway.text],
      ["Web", web, await web.text()],
    ]) {
      assert.equal(response.status, status, layer + " rejection");
      assert.ok(
        !containsPrivate(text + JSON.stringify([...response.headers])),
        layer + " exposed private data",
      );
      assert.ok(!Object.hasOwn(JSON.parse(text), "data"), layer + " returned a data object");
    }
  }
  console.log("PASS AT-21 Gateway and Web validation and conflicting retry responses");
  return async () => {
    await Promise.all(streams.map((stream) => finished(stream)));
    assert.equal(leaks.size, 0, "Private markers in service output from " + [...leaks].join(", "));
    console.log(
      "PASS AT-21 checked stdout and stderr for " + spawned.length + " processes through shutdown",
    );
  };
}
