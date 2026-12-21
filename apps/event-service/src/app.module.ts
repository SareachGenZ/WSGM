import { Logger, Module } from "@nestjs/common";
import { startAuditRelay, type OutboxRelayRunner } from "@wgms/observability";
import { parseServiceEnv, SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { HealthController } from "./health/health.controller.js";

import { PrismaClient } from "../generated/prisma/index.js";
import { EventDetails } from "./event-details.js";
import { StaffStateController } from "./staff-state.controller.js";
import { EventController } from "./event.controller.js";

class EventDatabase extends PrismaClient {
  private relay?: OutboxRelayRunner;
  constructor(private readonly env: ServiceEnv) {
    super(env.DATABASE_URL ? { datasourceUrl: env.DATABASE_URL } : {});
  }
  onModuleInit() {
    if (this.env.DATABASE_URL && this.env.BROKER_URL) {
      this.relay = startAuditRelay(this, {
        brokerUrl: this.env.BROKER_URL,
        queueName: this.env.AUDIT_SERVICE_QUEUE,
        routingKey: "event.#",
        pollIntervalMs: this.env.OUTBOX_RELAY_INTERVAL_MS,
        onError: () => Logger.warn("Event outbox poll failed. Retrying."),
      });
    }
  }
  async onModuleDestroy() {
    try {
      await this.relay?.stop();
    } finally {
      await this.$disconnect();
    }
  }
}

@Module({
  controllers: [HealthController, EventController, StaffStateController],
  providers: [
    {
      provide: EventDatabase,
      inject: [SERVICE_ENV_TOKEN],
      useFactory: (env: ServiceEnv) => new EventDatabase(env),
    },
    {
      provide: EventDetails,
      inject: [EventDatabase, SERVICE_ENV_TOKEN],
      useFactory: (db: EventDatabase, env: ServiceEnv) => new EventDetails(db, env),
    },
    {
      provide: SERVICE_ENV_TOKEN,
      useFactory: () => parseServiceEnv(),
    },
  ],
})
export class AppModule {}
