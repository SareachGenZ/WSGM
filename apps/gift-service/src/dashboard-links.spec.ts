import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../generated/prisma/index.js";
import type { ServiceEnv } from "./config/env.js";
import { GiftReads } from "./gift-reads.js";
import { giftAccess } from "./submission-access.js";

jest.mock("./submission-access.js", () => ({ giftAccess: jest.fn() }));
const eventId = randomUUID();
const actorId = randomUUID();
const findMany = jest.fn().mockResolvedValue([]);
const findFirst = jest.fn().mockResolvedValue({ id: randomUUID() });
const start = new Date("2026-12-24T17:00:00Z");
const endExclusive = new Date("2026-12-25T17:00:00Z");
const bounds = jest.fn().mockResolvedValue([{ start, endExclusive }]);
const service = new GiftReads(
  { gift: { findMany, findFirst }, $queryRaw: bounds } as unknown as PrismaClient,
  {} as ServiceEnv,
);
const list = (query: unknown, review = false) =>
  service.read(eventId, actorId, randomUUID(), undefined, query, review);
beforeEach(() => {
  jest.clearAllMocks();
  (giftAccess as jest.Mock).mockResolvedValue({
    readEvent: async () => ({ eventId, status: "ACTIVE", timezone: "Asia/Phnom_Penh" }),
  });
});
it.each(["USD", "KHR"])(
  "applies verified %s filters before cursor and reference search",
  async (currency) => {
    const cursor = randomUUID();
    await list({
      status: "VERIFIED",
      type: "CASH",
      currency,
      cursor,
      q: "gift",
      from: "2026-12-25",
      to: "2026-12-25",
    });
    const where = {
      eventId,
      status: "VERIFIED",
      type: "CASH",
      effectiveRevision: { is: { currency } },
      reference: { contains: "gift", mode: "insensitive" },
      collectedAt: { gte: start, lt: endExclusive },
    };
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ...where, id: cursor } }),
    );
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where, cursor: { id: cursor }, skip: 1 }),
    );
    expect(bounds).toHaveBeenCalledWith(
      expect.anything(),
      "2026-12-25",
      "Asia/Phnom_Penh",
      "2026-12-25",
      "Asia/Phnom_Penh",
    );
  },
);
it("lists pending gifts without changing reviewer eligibility", async () => {
  await list({ status: "PENDING" });
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({ where: { eventId, status: "PENDING" } }),
  );
  await expect(list({ status: "VERIFIED" }, true)).rejects.toMatchObject({ status: 400 });
  await list({}, true);
  expect(findMany).toHaveBeenLastCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        status: "PENDING",
        collectorId: { not: actorId },
        revisions: { none: { authorId: actorId } },
      }),
    }),
  );
});
it.each([{ currency: "USD" }, { from: "2026-02-20", to: "2026-01-01" }, { eventId: randomUUID() }])(
  "rejects unsupported directory filters %p",
  async (query) => {
    await expect(list(query)).rejects.toMatchObject({ status: 400 });
    expect(findMany).not.toHaveBeenCalled();
  },
);
