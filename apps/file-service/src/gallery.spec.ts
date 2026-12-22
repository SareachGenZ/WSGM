import { randomUUID } from "node:crypto";
import { Uploads } from "./uploads.js";
it("paginates only released wedding images after authorization", async () => {
  const eventId = randomUUID(),
    after = randomUUID();
  const rows = Array.from({ length: 13 }, () => ({ id: randomUUID(), eventId }));
  const findMany = jest.fn().mockResolvedValue(rows);
  const authorize = jest.fn().mockRejectedValueOnce(new Error("revoked")).mockResolvedValue(null);
  const list = () =>
    Uploads.prototype.weddingImages.call(
      { authorize, db: { fileObject: { findMany } } } as unknown as Uploads,
      { eventId, uploaderId: randomUUID(), correlationId: randomUUID() },
      undefined,
      after,
    );
  await expect(list()).rejects.toThrow("revoked");
  expect(findMany).not.toHaveBeenCalled();
  expect(await list()).toEqual({ eventId, images: rows.slice(0, 12), next: rows[11]?.id });
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        eventId,
        ownerId: eventId,
        ownerType: "EVENT",
        status: "READY",
        generation: { not: null },
        expiresAt: null,
        mimeType: { in: ["image/jpeg", "image/png", "image/webp"] },
        id: { gt: after },
      },
    }),
  );
});
