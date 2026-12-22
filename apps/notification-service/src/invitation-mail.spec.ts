import { parseServiceEnv } from "./config/env.js";
import type { Inbox } from "./inbox.js";
import { InvitationMail } from "./invitation-mail.js";

it("keeps guest delivery off by default and rejects incomplete opt-in", () => {
  expect(parseServiceEnv({}).INVITATION_EMAIL_ENABLED).toBe("false");
  expect(() => parseServiceEnv({ INVITATION_EMAIL_ENABLED: "true" })).toThrow();
});

it("runs one poll at a time and stops polling after shutdown", async () => {
  jest.useFakeTimers();
  const worker = new InvitationMail(
    { ...parseServiceEnv({}), INVITATION_EMAIL_ENABLED: "true" },
    {} as Inbox,
  );
  const poll = jest.spyOn(worker, "runOne").mockResolvedValue(undefined);
  try {
    worker.onModuleInit();
    jest.advanceTimersByTime(3000);
    expect(poll).toHaveBeenCalledTimes(1);
    await worker.onModuleDestroy();
    jest.advanceTimersByTime(3000);
    expect(poll).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});
