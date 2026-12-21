import { parseServiceEnv } from "../config/env.js";
import { HealthController } from "./health.controller.js";

describe("guest-service health and env", () => {
  it("parses default environment safely", () => {
    const env = parseServiceEnv({ NODE_ENV: "test" });
    expect(env.SERVICE_NAME).toBe("guest-service");
    expect(env.PORT).toBe(4004);
    expect(env.BROKER_URL).toBeUndefined();
    expect(env.AUDIT_SERVICE_QUEUE).toBe("wgms.audit.events");
    expect(() => parseServiceEnv({ BROKER_URL: "https://localhost" })).toThrow();
    expect(() => parseServiceEnv({ OUTBOX_RELAY_INTERVAL_MS: "0" })).toThrow();
  });

  it("requires DATABASE_URL in production", () => {
    expect(() => parseServiceEnv({ NODE_ENV: "production" })).toThrow(
      "DATABASE_URL is required in production for guest-service",
    );
  });

  it("returns liveness and readiness status without leaking secrets", () => {
    const env = parseServiceEnv({ NODE_ENV: "test" });
    const controller = new HealthController(env);

    const live = controller.live();
    expect(live.status).toBe("ok");
    expect(live.service).toBe("guest-service");

    const ready = controller.ready();
    expect(ready.status).toBe("ready");
    expect(ready.service).toBe("guest-service");
    expect(ready.databaseConfigured).toBe(false);
  });
});
