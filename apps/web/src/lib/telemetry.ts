type Settings = Record<string, string | undefined>;
const sections = ["dashboard", "events", "notifications", "settings", "admin"];

function section(path: string) {
  const segment = path.split(/[/?#]/, 2)[1];
  return sections.find((name) => name === segment);
}

// Never forward incoming headers, exception text, request URLs or browser identifiers.
async function deliver(endpoint: URL, body: string, contentType: string, send: typeof fetch) {
  const response = await send(endpoint, {
    method: "POST",
    headers: { "Content-Type": contentType, "User-Agent": "WGMS-Web/1" },
    body,
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(1500),
  });
  await response.body?.cancel();
  return response.ok;
}

export async function trackSection(path: string, env: Settings = process.env, send = fetch) {
  if (env.WGMS_UMAMI_ENABLED !== "true") return false;
  const area = section(path);
  const website = env.NEXT_PUBLIC_UMAMI_WEBSITE_ID;
  if (!area || !website || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(website))
    return false;
  try {
    const url = new URL(env.NEXT_PUBLIC_UMAMI_URL ?? "");
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/"
    )
      return false;
    url.pathname = "/api/send";
    return await deliver(
      url,
      JSON.stringify({
        type: "event",
        payload: { website, url: "/" + area, name: "section-entry" },
      }),
      "application/json",
      send,
    );
  } catch {
    return false;
  }
}

export async function reportServerError(path: string, env: Settings = process.env, send = fetch) {
  if (env.WGMS_SENTRY_ENABLED !== "true") return false;
  const release = env.WGMS_RELEASE_SHA;
  if (!release || !/^[a-f0-9]{7,64}$/i.test(release)) return false;
  try {
    const dsn = new URL(env.SENTRY_DSN ?? "");
    if (
      dsn.protocol !== "https:" ||
      !/^[a-f0-9]{32}$/i.test(dsn.username) ||
      dsn.password ||
      !/^\/[0-9]+$/.test(dsn.pathname) ||
      dsn.search ||
      dsn.hash
    )
      return false;
    const endpoint = new URL("/api" + dsn.pathname + "/envelope/", dsn.origin);
    const event_id = crypto.randomUUID().replaceAll("-", "");
    const envelope =
      [
        { event_id, dsn: dsn.href, sent_at: new Date().toISOString() },
        { type: "event" },
        {
          event_id,
          platform: "javascript",
          level: "error",
          release,
          message: "WGMS Web server request failed",
          tags: { section: section(path) ?? "other" },
        },
      ]
        .map((item) => JSON.stringify(item))
        .join("\n") + "\n";
    return await deliver(endpoint, envelope, "application/x-sentry-envelope", send);
  } catch {
    return false;
  }
}
