import { parseServiceEnv } from "../config/env.js";
import { HealthController } from "./health.controller.js";
import { AuditPrismaService } from "../infrastructure/persistence/prisma.service.js";
import { AuditService } from "../application/audit/audit.service.js";
const audit = () =>
  new AuditService({ queryAuditEntries: jest.fn(), recordAuditEntryIdempotently: jest.fn() });

describe("audit-service health and env", () => {
  it("parses default environment safely", () => {
    const env = parseServiceEnv({ NODE_ENV: "test" });
    expect(env.SERVICE_NAME).toBe("audit-service");
    expect(env.PORT).toBe(4011);
  });

  it("requires DATABASE_URL in production", () => {
    expect(() => parseServiceEnv({ NODE_ENV: "production" })).toThrow(
      "DATABASE_URL is required in production for audit-service",
    );
  });

  it("keeps liveness independent and fails readiness without a database", async () => {
    const env = parseServiceEnv({ NODE_ENV: "test" });
    const controller = new HealthController(env, new AuditPrismaService(env), audit());

    const live = controller.live();
    expect(live.status).toBe("ok");
    expect(live.service).toBe("audit-service");

    await expect(controller.ready()).rejects.toMatchObject({ status: 503 });
    await expect(controller.metrics()).rejects.toMatchObject({ status: 404 });
  });
  it("bounds a stalled database probe and detects broker loss and recovery", async () => {
    jest.useFakeTimers();
    try {
      const env = parseServiceEnv({
        BROKER_URL: "amqp://localhost",
        AUDIT_MONITOR_TOKEN: "x".repeat(32),
      });
      const db = new AuditPrismaService(env),
        service = audit();
      const probe = jest.fn().mockResolvedValue([]);
      jest
        .spyOn(db, "getClient")
        .mockReturnValue({ $queryRaw: probe } as unknown as ReturnType<typeof db.getClient>);
      const controller = new HealthController(env, db, service);
      const metrics = () => controller.metrics("Bearer " + env.AUDIT_MONITOR_TOKEN);
      expect(await metrics()).toContain("wgms_audit_ready 0");
      service.subscribed = true;
      await expect(controller.ready()).resolves.toMatchObject({ status: "ready" });
      probe.mockReturnValue(new Promise(() => {}));
      const fail = expect(controller.ready()).rejects.toMatchObject({ status: 503 });
      await jest.advanceTimersByTimeAsync(1500);
      await fail;
      expect(service.metrics.readiness_failures).toBe(2);
      expect(service.metrics.exports).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
  it("exposes a fixed outage signal and keeps failure details private", async () => {
    const token = "t".repeat(32);
    const env = parseServiceEnv({ AUDIT_MONITOR_TOKEN: token });
    const db = new AuditPrismaService(env);
    const probe = jest
      .fn()
      .mockRejectedValueOnce(new Error("private@example.test"))
      .mockResolvedValue([]);
    jest
      .spyOn(db, "getClient")
      .mockReturnValue({ $queryRaw: probe } as unknown as ReturnType<typeof db.getClient>);
    const controller = new HealthController(env, db, audit());
    const outage = await controller.metrics("Bearer " + token);
    expect(outage).toContain("wgms_audit_ready 0");
    expect(outage).not.toContain("private@example.test");
    expect(outage).not.toContain(token);
    expect(await controller.metrics("Bearer " + token)).toContain("wgms_audit_ready 1");
  });
});
