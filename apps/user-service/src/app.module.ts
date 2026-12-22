import { Module } from "@nestjs/common";
import { EventStateClient } from "./infrastructure/http/event-state.client.js";
import { EVENT_STATE } from "./application/rbac/rbac.service.js";
import { RbacService } from "./application/rbac/rbac.service.js";
import { UserManagementService } from "./application/users/user-management.service.js";
import { PlatformSettingsService } from "./application/users/platform-settings.service.js";
import { parseServiceEnv, SERVICE_ENV_TOKEN } from "./config/env.js";
import { RBAC_STORE_PORT } from "./domain/rbac/rbac-store.port.js";
import { USER_STORE_PORT } from "./domain/users/user-store.port.js";
import { HealthController } from "./health/health.controller.js";
import {
  EventAssignmentsController,
  InternalRbacController,
  RolesController,
} from "./infrastructure/http/rbac.controllers.js";
import {
  InternalUsersController,
  PlatformSettingsController,
  MeController,
  UsersController,
} from "./infrastructure/http/user.controllers.js";
import { PrismaRbacStore } from "./infrastructure/persistence/prisma-rbac.store.js";
import { UserOutboxRelay } from "./infrastructure/persistence/prisma-user-outbox.relay.js";
import { PrismaUserStore } from "./infrastructure/persistence/prisma-user.store.js";
import { UserPrismaService } from "./infrastructure/persistence/prisma.service.js";

@Module({
  controllers: [
    HealthController,
    PlatformSettingsController,
    MeController,
    UsersController,
    InternalUsersController,
    RolesController,
    EventAssignmentsController,
    InternalRbacController,
  ],
  providers: [
    {
      provide: SERVICE_ENV_TOKEN,
      useFactory: () => parseServiceEnv(),
    },
    { provide: EVENT_STATE, useClass: EventStateClient },
    UserPrismaService,
    PlatformSettingsService,
    PrismaUserStore,
    PrismaRbacStore,
    UserOutboxRelay,
    {
      provide: USER_STORE_PORT,
      useExisting: PrismaUserStore,
    },
    {
      provide: RBAC_STORE_PORT,
      useExisting: PrismaRbacStore,
    },
    UserManagementService,
    RbacService,
  ],
  exports: [UserManagementService, RbacService],
})
export class AppModule {}
