import { uploadImage } from "./image-upload";
const scope = { eventId: crypto.randomUUID(), partition: "isolated" };
const file = new File(["image"], "private.png", { type: "image/png" });
const fileId = crypto.randomUUID();
const uploadUrl = "https://storage.googleapis.com/bucket/uploads/" + fileId;
const intent = () => Response.json({ data: { fileId, uploadUrl } });
afterEach(() => {
  jest.restoreAllMocks();
});
it("waits for the scanner using the same completion key and one PUT", async () => {
  const transport = jest
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(intent())
    .mockResolvedValueOnce(new Response())
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ data: { fileId, status: "READY" } }));
  await expect(uploadImage(scope, "EVENT", scope.eventId, file)).resolves.toBe(fileId);
  const calls = transport.mock.calls;
  expect(calls.filter(([, options]) => options?.method === "PUT")).toHaveLength(1);
  for (const [path, options] of calls.slice(2)) {
    expect(path).toBe("/api/bff/images/" + scope.eventId + "/" + fileId);
    expect(options?.headers).toEqual(calls[2]?.[1]?.headers);
  }
});
it.each([403, 410, 422])("does not retry permanent completion failure %i", async (status) => {
  const transport = jest
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(intent())
    .mockResolvedValueOnce(new Response())
    .mockResolvedValueOnce(new Response(null, { status }));
  await expect(uploadImage(scope, "EVENT", scope.eventId, file)).rejects.toThrow();
  expect(transport).toHaveBeenCalledTimes(3);
});
it("stops after a context switch while the scan is pending", async () => {
  let current = true;
  const transport = jest
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(intent())
    .mockResolvedValueOnce(new Response())
    .mockImplementationOnce(async () => {
      current = false;
      return new Response(null, { status: 409 });
    });
  await expect(uploadImage(scope, "EVENT", scope.eventId, file, () => current)).rejects.toThrow();
  expect(transport).toHaveBeenCalledTimes(3);
});
it("blocks cross-event ownership and invalid files before issuing an intent", async () => {
  const fetcher = jest.spyOn(globalThis, "fetch").mockRejectedValue(new Error());
  await expect(uploadImage(scope, "EVENT", crypto.randomUUID(), file)).rejects.toThrow();
  await expect(uploadImage(scope, "EVENT", scope.eventId, new File([], "empty"))).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
});
it("binds the gift key and retries lost completion with the original key", async () => {
  const key = crypto.randomUUID();
  const fetcher = jest
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(intent())
    .mockResolvedValueOnce(new Response())
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(Response.json({ data: { fileId, status: "READY" } }));
  expect(await uploadImage(scope, "GIFT", key, file)).toBe(fileId);
  const calls = fetcher.mock.calls;
  expect(JSON.parse(String(calls[0]?.[1]?.body))).toMatchObject({
    ownerId: key,
    ownerType: "GIFT",
    sizeBytes: 5,
  });
  expect(calls[1]?.[1]).toMatchObject({
    credentials: "omit",
    redirect: "error",
    headers: { "x-goog-if-generation-match": "0" },
  });
  expect(calls[2]?.[1]?.headers).toEqual(calls[3]?.[1]?.headers);
});
it("stops on a failed PUT and permits a fresh event upload", async () => {
  const fetcher = jest
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(intent())
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  await expect(uploadImage(scope, "EVENT", scope.eventId, file)).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(2);
  fetcher
    .mockResolvedValueOnce(intent())
    .mockResolvedValueOnce(new Response())
    .mockResolvedValueOnce(Response.json({ data: { fileId, status: "READY" } }));
  expect(await uploadImage(scope, "EVENT", scope.eventId, file)).toBe(fileId);
});
