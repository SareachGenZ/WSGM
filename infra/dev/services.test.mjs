import assert from "node:assert/strict";
import test from "node:test";
import { parseServiceEnv as gateway } from "../../apps/gateway/dist/config/env.js";
import { parseServiceEnv as invitation } from "../../apps/invitation-service/dist/config/env.js";
import { parseServiceEnv as notification } from "../../apps/notification-service/dist/config/env.js";
import { communicationsEnv } from "./services.mjs";

test("local communications have authenticated routes and broker access with email off", () => {
  const origin = (port) => "http://127.0.0.1:" + port;
  const internal = { INTERNAL_SERVICE_TOKEN: "x".repeat(64), USER_SERVICE_ORIGIN: origin(4002) };
  const broker = "amqp://127.0.0.1:5672";
  const config = communicationsEnv(origin, internal, broker);
  const proxy = gateway({ ...internal, ...config.gateway });
  const invites = invitation(config.invitation);
  const inbox = notification(config.notification);
  assert.equal(proxy.INVITATION_SERVICE_ORIGIN, origin(4005));
  assert.equal(proxy.NOTIFICATION_SERVICE_ORIGIN, origin(4009));
  assert.equal(invites.EVENT_SERVICE_ORIGIN, origin(4003));
  assert.equal(invites.GUEST_SERVICE_ORIGIN, origin(4004));
  for (const service of [invites, inbox]) {
    assert.equal(service.INTERNAL_SERVICE_TOKEN, internal.INTERNAL_SERVICE_TOKEN);
    assert.equal(service.USER_SERVICE_ORIGIN, origin(4002));
    assert.equal(service.BROKER_URL, broker);
    assert.equal(service.INVITATION_EMAIL_ENABLED, "false");
  }
  assert.equal(inbox.NOTIFICATION_EMAIL_ENABLED, "false");
  assert.equal(proxy.RESEND_WEBHOOK_ENABLED, "false");
});
