import { reportServerError, trackSection } from "./telemetry";
import { onRequestError } from "../instrumentation";

const env = {
  WGMS_UMAMI_ENABLED: "true",
  WGMS_SENTRY_ENABLED: "true",
  NEXT_PUBLIC_UMAMI_WEBSITE_ID: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  NEXT_PUBLIC_UMAMI_URL: "https://stats.example.test",
  SENTRY_DSN: "https://" + "b".repeat(32) + "@errors.example.test/123",
  WGMS_RELEASE_SHA: "abcdef1",
};
const path = "/events/private-id/guest@example.test?gift=99999.99&token=private";
it("keeps request headers, route details and exception data out of the Web error hook", async () => {
  const send = jest
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 202 }));
  const settings = jest.replaceProperty(process, "env", { ...process.env, ...env });
  try {
    await onRequestError(
      new Error("SyntheticGuestAT21 783621.49", { cause: new Error("private-cause") }),
      {
        path,
        method: "POST",
        headers: { authorization: "Bearer synthetic-secret", cookie: "session=private-cookie" },
      },
      {
        routerKind: "App Router",
        routeType: "route",
        routePath: "/events/private-route",
        revalidateReason: undefined,
      },
    );
    expect(send).toHaveBeenCalledTimes(1);
    const [call] = send.mock.calls;
    if (!call) throw new Error("Expected a telemetry request");
    const [url, options] = call;
    expect(String(url)).toBe("https://errors.example.test/api/123/envelope/");
    const payload = String(options?.body).trim().split("\n")[2];
    if (!payload) throw new Error("Missing error envelope payload");
    expect(JSON.parse(payload)).toEqual({
      event_id: expect.any(String),
      platform: "javascript",
      level: "error",
      release: env.WGMS_RELEASE_SHA,
      message: "WGMS Web server request failed",
      tags: { section: "events" },
    });
    expect(JSON.stringify([String(url), options])).not.toMatch(
      /private|guest@|99999|783621|SyntheticGuestAT21|synthetic-secret|token=/,
    );
  } finally {
    settings.restore();
    send.mockRestore();
  }
});
it("allows only a fixed section and approved metadata in outbound telemetry", async () => {
  const send = jest.fn(
    async (_url: URL | RequestInfo, _options?: RequestInit) => new Response(null, { status: 202 }),
  );
  expect(await trackSection(path, env, send)).toBe(true);
  expect(await reportServerError(path, env, send)).toBe(true);
  const [stats, errors] = send.mock.calls;
  expect(send).toHaveBeenCalledTimes(2);
  if (!stats || !errors) throw new Error("Expected both telemetry requests");
  expect(String(stats[0])).toBe("https://stats.example.test/api/send");
  expect(JSON.parse(String(stats[1]?.body))).toEqual({
    type: "event",
    payload: { name: "section-entry", url: "/events", website: env.NEXT_PUBLIC_UMAMI_WEBSITE_ID },
  });
  expect(String(errors[0])).toBe("https://errors.example.test/api/123/envelope/");
  const lines = String(errors[1]?.body)
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(lines[2]).toMatchObject({
    release: "abcdef1",
    tags: { section: "events" },
    event_id: lines[0].event_id,
  });
  for (const [, options] of send.mock.calls)
    expect(options).toMatchObject({ credentials: "omit", redirect: "error", cache: "no-store" });
  expect(JSON.stringify(send.mock.calls)).not.toMatch(/private|guest@|99999|token=/);
});
it("defaults off, rejects unsafe destinations and isolates provider failures", async () => {
  const send = jest.fn(async () => {
    throw Error("offline");
  });
  await trackSection(path, {}, send);
  await reportServerError(path, {}, send);
  await trackSection("/reset-password?secret", env, send);
  await trackSection(path, { ...env, NEXT_PUBLIC_UMAMI_URL: "http://stats.example.test" }, send);
  await reportServerError(path, { ...env, WGMS_RELEASE_SHA: "private" }, send);
  expect(send).not.toHaveBeenCalled();
  expect(await trackSection(path, env, send)).toBe(false);
  expect(await reportServerError(path, env, send)).toBe(false);
  expect(send).toHaveBeenCalledTimes(2);
});
