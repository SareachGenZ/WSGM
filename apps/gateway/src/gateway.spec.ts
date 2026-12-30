import { NestFactory } from "@nestjs/core";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { AppModule } from "./app.module.js";
import { parseServiceEnv } from "./config/env.js";
import { configureGateway } from "./gateway.js";

it("propagates correlation across HTTP, conceals metrics and sanitizes malformed JSON", async () => {
  const id = randomUUID();
  const token = randomUUID();
  let received: string | string[] | undefined;
  let authorization: string | undefined;
  const upstream = createServer((req, res) => {
    received = req.headers["x-correlation-id"];
    authorization = req.headers.authorization;
    res.end(JSON.stringify({ status: "ready", privateValue: "synthetic-private" }));
  });
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  const app = await NestFactory.create(AppModule, { logger: false });
  try {
    configureGateway(
      app,
      parseServiceEnv({
        GATEWAY_MONITOR_TOKEN: token,
        AUTH_SERVICE_ORIGIN: "http://127.0.0.1:" + (upstream.address() as AddressInfo).port,
      }),
    );
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    expect((await fetch(base + "/metrics")).status).toBe(404);
    const headers = { authorization: "Bearer " + token, "x-correlation-id": id };
    const live = await fetch(base + "/health/live");
    expect(live.status).toBe(200);
    expect(live.headers.get("x-powered-by")).toBeNull();
    expect(live.headers.get("x-content-type-options")).toBe("nosniff");
    expect(live.headers.get("x-frame-options")).toBe("DENY");
    expect(live.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(live.headers.get("cache-control")).toBe("no-store");
    const ready = await fetch(base + "/api/v1/health/auth/ready", { headers });
    expect(await ready.json()).toEqual({
      data: { service: "auth-service", status: "ready" },
      correlationId: id,
    });
    expect(received).toBe(id);
    expect(authorization).toBeUndefined();
    const invalid = await fetch(base + "/api/v1/events", {
      method: "POST",
      headers: { "content-type": "application/json", "x-correlation-id": id },
      body: "{synthetic-private",
    });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({
      error: { code: "BAD_REQUEST", message: "Invalid request", fieldErrors: [] },
      correlationId: id,
    });
    expect(await (await fetch(base + "/metrics", { headers })).text()).toContain(
      "wgms_gateway_errors_total 2",
    );
  } finally {
    await app.close();
    upstream.closeAllConnections();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
});
