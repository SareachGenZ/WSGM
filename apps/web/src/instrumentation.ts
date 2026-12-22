import type { Instrumentation } from "next";
import { reportServerError } from "./lib/telemetry";

export const onRequestError: Instrumentation.onRequestError = async (_error, request) => {
  await reportServerError(request.path);
};
