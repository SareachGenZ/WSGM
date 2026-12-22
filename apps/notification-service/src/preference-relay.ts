import {
  Inject,
  Injectable,
  Logger,
  type OnModuleInit,
  type OnModuleDestroy,
} from "@nestjs/common";
import {
  createPrismaOutboxRelayAdapter,
  OutboxRelayRunner,
  RabbitMqDomainPublisher,
} from "@wgms/observability";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { Inbox } from "./inbox.js";

@Injectable()
export class PreferenceRelay implements OnModuleInit, OnModuleDestroy {
  private runner?: OutboxRelayRunner;
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(Inbox) private readonly inbox: Inbox,
  ) {}
  onModuleInit() {
    if (!this.env.BROKER_URL || !this.env.DATABASE_URL) return;
    this.runner = new OutboxRelayRunner(
      createPrismaOutboxRelayAdapter(() => this.inbox.db),
      new RabbitMqDomainPublisher(this.env.BROKER_URL),
      { onError: () => Logger.warn("Preference audit delivery deferred") },
    );
    this.runner.start();
  }
  async onModuleDestroy() {
    await this.runner?.stop();
  }
}
