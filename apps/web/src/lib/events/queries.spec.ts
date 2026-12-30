import { isCancelledError } from "@tanstack/react-query";
import {
  choicesQuery,
  dashboardQuery,
  clearEventQueries,
  detailsQuery,
  eventKey,
  makeEventClient,
} from "./queries";

const a = { partition: "session-A", eventId: "10000000-0000-4000-8000-000000000001" };
const b = { ...a, eventId: "20000000-0000-4000-8000-000000000002" };
const original = global.fetch;
const changed = jest.fn();
const client = makeEventClient(changed);

afterEach(() => {
  clearEventQueries(client);
  changed.mockReset();
  global.fetch = original;
});

it("AT-22 discards A even if its transport finishes after B and ignores abort", async () => {
  const first = Promise.withResolvers<Response>();
  let signal: AbortSignal | null | undefined;
  global.fetch = jest.fn(async (url, init) => {
    if (String(url).endsWith(a.eventId)) {
      signal = init?.signal;
      return first.promise;
    }
    return Response.json({ data: { id: b.eventId, title: "B" } });
  });
  const pending = client.fetchQuery(detailsQuery(a)).catch((error) => error);
  client.setQueryData(choicesQuery(a).queryKey, [{ id: a.eventId, title: "A" }]);
  clearEventQueries(client);
  expect(signal?.aborted).toBe(true);
  const second = await client.fetchQuery(detailsQuery(b));
  first.resolve(Response.json({ data: { id: a.eventId, title: "A" } }));
  expect(isCancelledError(await pending)).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(client.getQueryData(detailsQuery(b).queryKey)).toEqual(second);
  expect(second.data.title).toBe("B");
  expect(client.getQueryCache().getAll()).toHaveLength(1);
  expect(changed).not.toHaveBeenCalled();
});

it("separates users, weddings, resources and filters", () => {
  const key = eventKey(a, "list", { status: "ACTIVE" });
  client.setQueryData(key, "private");
  for (const other of [
    eventKey({ ...a, partition: "session-B" }, "list", { status: "ACTIVE" }),
    eventKey(b, "list", { status: "ACTIVE" }),
    eventKey(a, "list", { status: "DRAFT" }),
    eventKey(a, "details", { status: "ACTIVE" }),
  ])
    expect(client.getQueryData(other)).toBeUndefined();
});
it("deduplicates concurrent requests and clears selector and detail queries on logout", async () => {
  const deferred = Promise.withResolvers<Response>();
  const request = jest.fn(() => deferred.promise);
  global.fetch = request;
  const first = client.fetchQuery(choicesQuery(a));
  const second = client.fetchQuery(choicesQuery(a));
  expect(request).toHaveBeenCalledTimes(1);
  deferred.resolve(Response.json([{ id: a.eventId, title: "A" }]));
  await Promise.all([first, second]);
  expect(client.getQueryData(choicesQuery(a).queryKey)).toBeDefined();
  clearEventQueries(client);
  expect(client.getQueryCache().getAll()).toHaveLength(0);
});
it("rejects a misrouted detail response", async () => {
  global.fetch = async () => Response.json({ data: { id: b.eventId } });
  await expect(client.fetchQuery(detailsQuery(a))).rejects.toMatchObject({ status: 404 });
  expect(client.getQueryData(detailsQuery(a).queryKey)).toBeUndefined();
});
it.each([401, 409])("signals expired or changed sessions on %i", async (status) => {
  global.fetch = async () => new Response(null, { status });
  await expect(client.fetchQuery(choicesQuery(a))).rejects.toMatchObject({ status });
  expect(changed).toHaveBeenCalledTimes(1);
});

it("separates dashboard queries by wedding, session and collection dates", async () => {
  const dates = { from: "2026-01-02" };
  const q = dashboardQuery(a, dates);
  expect(q.queryKey).not.toEqual(dashboardQuery(b, dates).queryKey);
  expect(q.queryKey).not.toEqual(dashboardQuery({ ...a, partition: "session-B" }, dates).queryKey);
  expect(q.queryKey).not.toEqual(dashboardQuery(a, {}).queryKey);
  global.fetch = jest.fn(async () => Response.json({ eventId: b.eventId }));
  await expect(client.fetchQuery(q)).rejects.toMatchObject({ status: 404 });
  expect(global.fetch).toHaveBeenCalledWith(
    "/api/bff/events/" + a.eventId + "?view=dashboard&from=2026-01-02",
    expect.objectContaining({ cache: "no-store" }),
  );
});
