import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../generated/prisma/index.js";
import type { ServiceEnv } from "./config/env.js";
import { GiftReads } from "./gift-reads.js";
import { giftAccess } from "./submission-access.js";

jest.mock("./submission-access.js", () => ({ giftAccess: jest.fn() }));
it("only includes attachment IDs on authorized physical gift details", async () => {
  const eventId = randomUUID(),
    id = randomUUID(),
    fileId = randomUUID();
  const row = {
    eventId,
    id,
    type: "PHYSICAL",
    status: "PENDING",
    revisions: [{}],
    collectedAt: new Date(),
    createdAt: new Date(),
    attachments: [{ fileId }],
  };
  const findFirst = jest.fn().mockResolvedValue(row);
  const reads = new GiftReads({ gift: { findFirst } } as unknown as PrismaClient, {} as ServiceEnv);
  const detail = () => reads.read(eventId, randomUUID(), randomUUID(), id, {});
  const readEvent = async () => ({ eventId });
  (giftAccess as jest.Mock)
    .mockResolvedValueOnce({ canDownload: false, readEvent })
    .mockResolvedValue({ canDownload: true, readEvent });
  expect((await detail()).data).not.toHaveProperty("fileIds");
  expect(findFirst.mock.calls[0][0].include.attachments).toBe(false);
  expect((await detail()).data).toMatchObject({ fileIds: [fileId] });
  row.type = "CASH";
  expect((await detail()).data).not.toHaveProperty("fileIds");
});
it("checks current event and download rights before disclosing a committed file", async () => {
  const eventId = randomUUID(),
    fileId = randomUUID(),
    actorId = randomUUID(),
    correlationId = randomUUID();
  const findFirst = jest.fn().mockResolvedValueOnce(null).mockResolvedValue({ eventId, fileId });
  const reads = new GiftReads(
    { giftAttachment: { findFirst } } as unknown as PrismaClient,
    {} as ServiceEnv,
  );
  const lookup = () => reads.attachment(eventId, fileId, actorId, correlationId);
  const readEvent = jest
    .fn()
    .mockResolvedValueOnce({ eventId: randomUUID() })
    .mockResolvedValue({ eventId });
  (giftAccess as jest.Mock)
    .mockResolvedValueOnce({ canDownload: false })
    .mockResolvedValue({ canDownload: true, readEvent });
  await expect(lookup()).rejects.toMatchObject({ status: 403 });
  await expect(lookup()).rejects.toMatchObject({ status: 404 });
  expect(findFirst).not.toHaveBeenCalled();
  await expect(lookup()).rejects.toMatchObject({ status: 404 });
  await expect(lookup()).resolves.toEqual({ data: { eventId, fileId }, correlationId });
  expect(giftAccess).toHaveBeenCalledWith({}, actorId, eventId, correlationId, "gifts.read");
  expect(findFirst).toHaveBeenCalledWith({
    where: { eventId, fileId, type: "PHYSICAL" },
    select: { eventId: true, fileId: true },
  });
});
