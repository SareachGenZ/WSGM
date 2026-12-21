import { randomUUID } from "node:crypto";
import { parseServiceEnv } from "./config/env.js";
import { FileLifecycle } from "./lifecycle.js";
import type { PrivateStorage } from "./storage.js";
import type { Uploads } from "./uploads.js";

afterEach(() => {
  jest.restoreAllMocks();
});

function fixture() {
  const eventId = randomUUID(),
    fileId = randomUUID();
  const ctx = { eventId, uploaderId: randomUUID(), correlationId: randomUUID() };
  const file = {
    id: fileId,
    eventId,
    uploaderId: randomUUID(),
    ownerType: "GIFT",
    evidenceHold: true,
    status: "READY",
    generation: "9",
    expiresAt: new Date(0),
    mimeType: "image/png",
  };
  const authorize = jest.fn().mockResolvedValue(null);
  const download = jest.fn().mockResolvedValue(Buffer.from("photo"));
  const service = new FileLifecycle(
    parseServiceEnv({
      GIFT_SERVICE_ORIGIN: "http://localhost:4006",
      INTERNAL_SERVICE_TOKEN: randomUUID(),
      FILE_DOWNLOAD_SECRET: randomUUID(),
    }),
    { authorize, db: { fileObject: { findFirst: async () => file } } } as unknown as Uploads,
    { download } as unknown as PrivateStorage,
  );
  const request = jest
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => Response.json({ data: { eventId, fileId } }));
  const link = () => service.link(ctx, fileId);
  const content = async () => {
    const { downloadUrl } = await link();
    const query = Object.fromEntries(new URL(downloadUrl, "https://example.test").searchParams);
    return service.content(ctx, fileId, query);
  };
  return { ctx, fileId, file, request, authorize, download, link, content };
}

it("confirms a committed attachment on link, redemption and after storage read", async () => {
  const { ctx, fileId, request, content } = fixture();
  await expect(content()).resolves.toMatchObject({ bytes: Buffer.from("photo") });
  expect(request).toHaveBeenCalledTimes(3);
  expect(request.mock.calls[0]?.[0].toString()).toBe(
    "http://localhost:4006/internal/events/" + ctx.eventId + "/gifts/attachments/" + fileId,
  );
  expect(request.mock.calls[0]?.[1]?.headers).toMatchObject({ "x-actor-id": ctx.uploaderId });
});

it("denies held but uncommitted, foreign, mismatched and unavailable Gift responses", async () => {
  const { ctx, fileId, request, link } = fixture();
  for (const data of [
    { eventId: randomUUID(), fileId },
    { eventId: ctx.eventId, fileId: randomUUID() },
  ]) {
    request.mockResolvedValueOnce(Response.json({ data }));
    await expect(link()).rejects.toMatchObject({ status: 404 });
  }
  for (const status of [404, 503]) {
    request.mockResolvedValueOnce(new Response(null, { status }));
    await expect(link()).rejects.toMatchObject({ status });
  }
});

it("keeps temporary uploads private and time limited", async () => {
  const { ctx, file, request, link } = fixture();
  file.evidenceHold = false;
  await expect(link()).rejects.toMatchObject({ status: 404 });
  file.uploaderId = ctx.uploaderId;
  await expect(link()).rejects.toMatchObject({ status: 410 });
  expect(request).not.toHaveBeenCalled();
});

it("withholds bytes when permission is revoked during retrieval", async () => {
  const { authorize, download, content } = fixture();
  download.mockImplementationOnce(async () => {
    authorize.mockRejectedValueOnce(new Error("revoked"));
    return Buffer.from("photo");
  });
  await expect(content()).rejects.toThrow("revoked");
});
