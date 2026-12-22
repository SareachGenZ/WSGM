import { NotFoundException } from "@nestjs/common";
import { parseServiceEnv } from "./config/env.js";
import type { ReportingDatabase } from "./reporting-database.js";
import { summarize } from "./summary.js";
import { ReportMetricsController, ReportReader } from "./summary.controller.js";

jest.mock("./summary.js", () => ({ summarize: jest.fn() }));

it("counts observed mismatches separately from unconfirmed or reconciled checks", async () => {
  const reader = new ReportReader(parseServiceEnv({}), {
    get: () => ({}),
  } as unknown as ReportingDatabase);
  const context = {
    eventId: "synthetic",
    read: async () => ({ eventId: "synthetic", timezone: "UTC" }),
  } as unknown as Parameters<ReportReader["load"]>[0];
  for (const status of ["STALE", "UNCONFIRMED", "RECONCILED", "STALE"]) {
    (summarize as jest.Mock).mockResolvedValueOnce({ freshness: { status } });
    await reader.load(context, {} as Parameters<ReportReader["load"]>[1]);
  }
  expect(reader.checks).toEqual({ stale: 2, unconfirmed: 1, reconciled: 1, failed: 0 });
});

it("restricts reconciliation counters to a dedicated credential", async () => {
  const key = "m".repeat(32);
  const config = { REPORTING_MONITOR_TOKEN: key };
  expect(() => parseServiceEnv({ ...config, INTERNAL_SERVICE_TOKEN: key })).toThrow();
  const env = parseServiceEnv(config);
  const reader = new ReportReader(env, {} as ReportingDatabase);
  const controller = new ReportMetricsController(reader, env);
  const auth = "Bearer " + key;
  expect(() => new ReportMetricsController(reader, parseServiceEnv({})).metrics(auth)).toThrow(
    NotFoundException,
  );
  expect(() => controller.metrics()).toThrow(NotFoundException);
  expect(() => controller.metrics("Bearer " + "x".repeat(32))).toThrow(NotFoundException);
  const context = {
    read: async () => {
      throw Error("private-marker");
    },
  } as unknown as Parameters<ReportReader["load"]>[0];
  await expect(reader.load(context, {} as Parameters<ReportReader["load"]>[1])).rejects.toThrow(
    "private-marker",
  );
  expect(controller.metrics(auth)).toBe(
    "wgms_reporting_stale_total 0\nwgms_reporting_reconciled_total 0\nwgms_reporting_unconfirmed_total 0\nwgms_reporting_failed_total 1\n",
  );
});
