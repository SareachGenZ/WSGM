import { POST } from "@/app/api/bff/images/[eventId]/[command]/route";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { accountGateway } from "@/lib/account/gateway";

jest.mock("@/lib/auth/bff-session", () => ({ getVerifiedBffSession: jest.fn() }));
jest.mock("@/lib/account/gateway", () => ({ accountGateway: jest.fn() }));
jest.mock("@/lib/env", () => ({ parseWebServerEnv: () => ({}) }));
jest.mock("@/lib/auth/security", () => ({
  assertSameOriginMutation: jest.fn(),
  CsrfOriginError: class extends Error {},
}));

const eventId = crypto.randomUUID();
const key = crypto.randomUUID();
const request = jest.fn();
beforeEach(() => {
  jest.clearAllMocks();
  (getVerifiedBffSession as jest.Mock).mockResolvedValue({
    status: "authenticated",
    cachePartition: "current",
    accessToken: "test",
  });
  (accountGateway as jest.Mock).mockReturnValue({ request });
});
function call(ownerId: string, partition = "current", ownerType = "EVENT") {
  return POST(
    new Request("https://example.test/", {
      method: "POST",
      headers: { "idempotency-key": key, "x-wgms-partition": partition },
      body: JSON.stringify({
        ownerType,
        ownerId,
        mimeType: "image/jpeg",
        sizeBytes: 1,
        checksum: "a".repeat(64),
      }),
    }),
    { params: Promise.resolve({ eventId, command: "upload-intents" }) },
  );
}
it("rejects a stale session partition, a foreign wedding and report uploads", async () => {
  expect((await call(eventId, "stale")).status).toBe(403);
  expect((await call(crypto.randomUUID())).status).toBe(422);
  expect((await call(eventId, "current", "REPORT")).status).toBe(422);
  expect(request).not.toHaveBeenCalled();
});
it("forwards the session-scoped intent with the same idempotency key", async () => {
  request.mockResolvedValueOnce({ data: { fileId: crypto.randomUUID() } });
  const result = await call(eventId);
  expect(result.status).toBe(201);
  expect(result.headers.get("cache-control")).toContain("no-store");
  expect(request).toHaveBeenCalledWith(
    "/api/v1/events/" + eventId + "/files/upload-intents",
    expect.objectContaining({ method: "POST", idempotencyKey: key }),
  );
});
it("rejects foreign gallery entries and a ticket for a different file", async () => {
  const invoke = (command: string, body: unknown) =>
    POST(
      new Request("https://example.test/", {
        method: "POST",
        headers: { "x-wgms-partition": "current" },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ eventId, command }) },
    );
  const id = crypto.randomUUID();
  request.mockResolvedValueOnce({
    data: { eventId, images: [{ id, eventId: crypto.randomUUID() }] },
  });
  expect((await invoke("gallery", {})).status).toBe(404);
  request.mockResolvedValueOnce({
    data: {
      downloadUrl:
        "/api/v1/events/" + eventId + "/files/" + crypto.randomUUID() + "/content?signature=test",
    },
  });
  expect((await invoke("preview", { id })).status).toBe(404);
});
