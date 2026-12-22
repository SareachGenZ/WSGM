import {
  Controller,
  Get,
  Inject,
  Header,
  Headers,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { verifyInternalServiceBearer } from "@wgms/authz";
import { AuditService } from "../application/audit/audit.service.js";
import { AuditPrismaService } from "../infrastructure/persistence/prisma.service.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "../config/env.js";

@Controller()
export class HealthController {
  private probe?: Promise<boolean>;
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(AuditPrismaService) private readonly db: AuditPrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get("health/live")
  @Header("Cache-Control", "no-store")
  live() {
    return {
      status: "ok",
      service: this.env.SERVICE_NAME,
      timestamp: new Date().toISOString(),
    };
  }

  private async databaseReady() {
    try {
      await this.db.getClient().$queryRaw`SELECT 1 FROM "AuditEntry" LIMIT 1`;
      return true;
    } catch {
      return false;
    }
  }

  @Get("health/ready")
  @Header("Cache-Control", "no-store")
  async ready() {
    // Share a single outstanding probe even if a request times out.
    this.probe ??= this.databaseReady().finally(() => {
      this.probe = undefined;
    });
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), 1500);
    });
    const database = await Promise.race([this.probe, timeout]);
    clearTimeout(timer);
    const broker = this.env.BROKER_URL
      ? this.audit.subscribed
        ? "connected"
        : "unavailable"
      : "disabled";
    const info = {
      service: this.env.SERVICE_NAME,
      databaseConfigured: Boolean(this.env.DATABASE_URL),
      database,
      broker,
      timestamp: new Date().toISOString(),
    };
    if (!database || broker === "unavailable") {
      this.audit.metrics.readiness_failures++;
      throw new ServiceUnavailableException({ ...info, status: "unavailable" });
    }
    return { ...info, status: "ready" };
  }

  @Get("metrics")
  @Header("Cache-Control", "no-store")
  @Header("Content-Type", "text/plain; version=0.0.4")
  async metrics(@Headers("authorization") bearer?: string) {
    if (
      !this.env.AUDIT_MONITOR_TOKEN ||
      !verifyInternalServiceBearer(bearer, this.env.AUDIT_MONITOR_TOKEN)
    )
      throw new NotFoundException();
    const ready = await this.ready().then(
      () => 1,
      () => 0,
    );
    return (
      [
        ...Object.entries(this.audit.metrics).map(
          ([key, value]) => "wgms_audit_" + key + "_total " + value,
        ),
        "wgms_audit_ready " + ready,
        "wgms_audit_broker_configured " + Number(Boolean(this.env.BROKER_URL)),
        "wgms_audit_subscribed " + Number(this.audit.subscribed),
      ].join("\n") + "\n"
    );
  }
}
