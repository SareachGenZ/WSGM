import { GET } from "@/app/api/bff/events/[resource]/route";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { accountGateway } from "@/lib/account/gateway";
jest.mock("@/lib/auth/bff-session", () => ({ getVerifiedBffSession: jest.fn() }));
jest.mock("@/lib/account/gateway", () => ({ accountGateway: jest.fn() }));

const id = "10000000-0000-4000-8000-000000000001";
const request = jest.fn();
const session = jest.mocked(getVerifiedBffSession);
function read(resource: string, partition = "current", search = "") {
  const req = new Request("http://localhost/api/bff/events/" + resource + search, {
    headers: { "x-wgms-partition": partition },
  });
  return GET(req, { params: Promise.resolve({ resource }) });
}
beforeEach(() => {
  jest.resetAllMocks();
  session.mockResolvedValue({
    status: "authenticated",
    user: { id, theme: "system", displayName: "Test", emailNormalized: "test@example.test" },
    platformPermissions: [],
    accessToken: "private",
    cachePartition: "current",
    bffSessionId: "server-only",
  });
  jest
    .mocked(accountGateway)
    .mockReturnValue({ request } as unknown as ReturnType<typeof accountGateway>);
});
it("blocks invalid routes, session changes and anonymous reads before calling the gateway", async () => {
  expect((await read("admin")).status).toBe(404);
  expect((await read(id, "previous")).status).toBe(409);
  session.mockResolvedValue({ status: "unauthenticated" });
  expect((await read("options")).status).toBe(401);
  expect(request).not.toHaveBeenCalled();
});
it("only exposes selector fields and forwards cancellation", async () => {
  request.mockResolvedValue({ data: [{ id, title: "Wedding", contact: "private" }] });
  const response = await read("options");
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual([{ id, title: "Wedding" }]);
  expect(request).toHaveBeenCalledWith(
    "/api/v1/events",
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
});
it("conceals an upstream scope mismatch", async () => {
  request.mockResolvedValue({ data: { id: "wrong", title: "private" } });
  const response = await read(id);
  expect(response.status).toBe(404);
  expect(await response.text()).not.toContain("private");
});

it("rejects another wedding's dashboard and unrecognized filters", async () => {
  const data = { eventId: id, timezone: "Asia/Phnom_Penh", checkedAt: "2026-12-18T00:00:00Z" };
  const dashboard = () => read(id, "current", "?view=dashboard");
  expect((await read(id, "current", "?view=dashboard&actor=other")).status).toBe(400);
  request.mockResolvedValueOnce({
    data: { ...data, eventId: "20000000-0000-4000-8000-000000000002" },
  });
  expect((await dashboard()).status).toBe(404);
  request.mockResolvedValueOnce({ data: { ...data, privateNotes: "hidden" } });
  expect(await (await dashboard()).json()).toEqual(data);
  expect(request).toHaveBeenCalledWith("/api/v1/events/" + id + "/dashboard", expect.anything());
});

it("queries one wedding's collection dates and preserves the four card values", async () => {
  const filters = { from: "2026-12-01", to: "2026-12-25" };
  const gifts = {
    records: 8,
    cash: 6,
    physical: 2,
    verified: 4,
    awaitingVerification: 3,
    verifiedCash: { USD: "123.45", KHR: "85000" },
    trend: [],
    recentCollections: [],
    recentActivity: [],
    freshness: { status: "UNCONFIRMED", lastGiftAppliedAt: null },
  };
  const data = {
    eventId: id,
    timezone: "Asia/Phnom_Penh",
    checkedAt: "2026-12-25T01:00:00Z",
    filters,
    gifts,
  };
  request.mockResolvedValueOnce({ data });
  const query = "?view=dashboard&from=2026-12-01&to=2026-12-25";
  const result = await read(id, "current", query);
  expect(result.status).toBe(200);
  expect((await result.json()).gifts).toEqual(gifts);
  expect(request).toHaveBeenCalledWith(
    "/api/v1/events/" + id + "/dashboard?from=2026-12-01&to=2026-12-25",
    expect.anything(),
  );
  request.mockResolvedValueOnce({ data: { ...data, filters: {} } });
  expect((await read(id, "current", query)).status).toBe(503);
});
it.each([
  "from=2026-02-30",
  "to=2026-01-01&from=2026-01-02",
  "view=dashboard",
  "from=2026-01-01&from=2026-01-02",
])("rejects invalid dashboard queries: %s", async (extra) => {
  expect((await read(id, "current", "?view=dashboard&" + extra)).status).toBe(400);
  expect(request).not.toHaveBeenCalled();
});
