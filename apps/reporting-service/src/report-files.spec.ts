import { randomUUID } from "node:crypto";
import type { ReportJob } from "../generated/prisma/index.js";
import { parseServiceEnv } from "./config/env.js";
import { exportsEnabled, ReportFiles } from "./report-files.js";

const config = {
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://localhost/test",
  FILE_SERVICE_ORIGIN: "http://file.test",
  USER_SERVICE_ORIGIN: "http://user.test",
  INTERNAL_SERVICE_TOKEN: randomUUID(),
  REPORT_FILE_TOKEN: randomUUID(),
};
const job = {
  eventId: randomUUID(),
  id: randomUUID(),
  requestedBy: randomUUID(),
  format: "CSV",
} as ReportJob;
const fileId = randomUUID();
const files = new ReportFiles(parseServiceEnv(config), job, randomUUID());
afterEach(() => {
  jest.restoreAllMocks();
});

it("requires separate service credentials and disables production fixture storage", () => {
  expect(exportsEnabled(parseServiceEnv(config))).toBe(true);
  expect(exportsEnabled(parseServiceEnv({ ...config, REPORT_FILE_TOKEN: "" }))).toBe(false);
  expect(() =>
    parseServiceEnv({ ...config, REPORT_FILE_TOKEN: config.INTERNAL_SERVICE_TOKEN }),
  ).toThrow();
  expect(() => parseServiceEnv({ ...config, FILE_SERVICE_ORIGIN: "" })).toThrow();
});

it("refuses foreign receipts and non-GCS destinations before transmitting bytes", async () => {
  const transport = jest.spyOn(globalThis, "fetch");
  const data = {
    eventId: job.eventId,
    jobId: job.id,
    fileId,
    uploadUrl: "https://storage.googleapis.com/fixture/uploads/" + fileId,
  };
  for (const patch of [
    { eventId: randomUUID() },
    { jobId: randomUUID() },
    { fileId: randomUUID() },
    { uploadUrl: "https://other.test/uploads/" + fileId },
  ]) {
    transport.mockResolvedValueOnce(Response.json({ data: { ...data, ...patch } }));
    await expect(files.store(Buffer.from("fixture"), new Date())).rejects.toThrow();
  }
  expect(transport).toHaveBeenCalledTimes(4);
});
it("rejects oversized, truncated and mismatched downloads", async () => {
  const transport = jest.spyOn(globalThis, "fetch");
  for (const [size, type] of [
    ["1", "text/csv"],
    ["12", "text/csv"],
    ["10485761", "text/csv"],
    ["3", "application/pdf"],
  ] as const) {
    transport.mockResolvedValueOnce(
      new Response("abc", { headers: { "content-length": size, "content-type": type } }),
    );
    await expect(files.read(fileId)).rejects.toThrow();
  }
});
