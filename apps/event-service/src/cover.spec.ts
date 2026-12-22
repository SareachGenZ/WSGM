import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../generated/prisma/index.js";
import { EventDetails } from "./event-details.js";
import { parseServiceEnv } from "./config/env.js";

const eventId = randomUUID(),
  fileId = randomUUID(),
  actor = randomUUID();
const updateMany = jest.fn(),
  create = jest.fn();
const transaction = jest.fn(async (work) =>
  work({
    weddingEvent: {
      updateMany,
      findUnique: async () => ({ id: eventId }),
      findUniqueOrThrow: async () => ({ id: eventId, coverFileId: fileId, version: 4 }),
    },
    outboxEvent: { create },
  }),
);
const service = new EventDetails(
  { $transaction: transaction } as unknown as PrismaClient,
  parseServiceEnv({
    FILE_SERVICE_ORIGIN: "https://file.test",
    INTERNAL_SERVICE_TOKEN: randomUUID(),
  }),
);
const select = () =>
  service.update(
    eventId,
    "metadata",
    { expectedVersion: 3, coverImage: fileId },
    actor,
    randomUUID(),
  );
afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});
it.each([403, 404, 503])("fails closed on File status %i", async (status) => {
  jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status }));
  await expect(select()).rejects.toMatchObject({ status: status === 404 ? 422 : status });
  expect(transaction).not.toHaveBeenCalled();
});
it("rejects a foreign image before opening a transaction", async () => {
  jest
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ data: { id: fileId, eventId: randomUUID() } }));
  await expect(select()).rejects.toMatchObject({ status: 422 });
  expect(transaction).not.toHaveBeenCalled();
});
it("uses the aggregate version and records only a successful change", async () => {
  jest
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => Response.json({ data: { id: fileId, eventId } }));
  updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
  await expect(select()).rejects.toMatchObject({ status: 409 });
  expect(create).not.toHaveBeenCalled();
  await select();
  expect(updateMany).toHaveBeenCalledWith({
    where: { id: eventId, version: 3, status: { notIn: ["ARCHIVED", "CANCELLED"] } },
    data: { coverFileId: fileId, version: 4 },
  });
  expect(create).toHaveBeenCalledWith({
    data: expect.objectContaining({
      aggregateVersion: 4,
      payloadJson: { actorId: actor, fields: ["coverFileId"] },
    }),
  });
});
