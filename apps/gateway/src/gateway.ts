import { HttpException, type ArgumentsHost, type INestApplication } from "@nestjs/common";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ServiceEnv } from "./config/env.js";

const header = "x-correlation-id";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sendError(response: ServerResponse, status: number, code: string, message: string) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(
    JSON.stringify({
      error: { code, message, fieldErrors: [] },
      correlationId: response.getHeader(header),
    }),
  );
}

export function configureGateway(app: INestApplication, env: ServiceEnv) {
  const httpInstance = app.getHttpAdapter().getInstance() as {
    disable?: (setting: string) => void;
  };
  httpInstance.disable?.("x-powered-by");
  let requests = 0;
  let errors = 0;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  const credential = env.GATEWAY_MONITOR_TOKEN && digest("Bearer " + env.GATEWAY_MONITOR_TOKEN);

  app.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const supplied = req.headers[header];
    const id = typeof supplied === "string" && uuid.test(supplied) ? supplied : randomUUID();
    req.headers[header] = id;
    res.setHeader(header, id);
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("x-frame-options", "DENY");
    res.setHeader("cross-origin-resource-policy", "same-origin");
    res.setHeader("cache-control", "no-store");
    res.once("finish", () => {
      requests++;
      if (res.statusCode >= 400) errors++;
    });

    const path = req.url?.split("?")[0];
    const audit = path === "/api/v1/health/audit/ready";
    if (
      req.method !== "GET" ||
      (path !== "/metrics" && !audit && path !== "/api/v1/health/auth/ready")
    ) {
      return next();
    }
    res.setHeader("cache-control", "no-store");
    if (!credential || !timingSafeEqual(credential, digest(req.headers.authorization ?? ""))) {
      return sendError(res, 404, "NOT_FOUND", "Resource not found");
    }
    if (path === "/metrics") {
      res.setHeader("content-type", "text/plain; version=0.0.4");
      res.end(`wgms_gateway_requests_total ${requests}\nwgms_gateway_errors_total ${errors}\n`);
      return;
    }
    const origin = audit ? env.AUDIT_SERVICE_ORIGIN : env.AUTH_SERVICE_ORIGIN;
    if (origin) {
      try {
        const upstream = await fetch(new URL("/health/ready", origin), {
          headers: { [header]: id },
          redirect: "error",
          signal: AbortSignal.timeout(2000),
        });
        const body: unknown = await upstream.json();
        if (
          upstream.ok &&
          body &&
          typeof body === "object" &&
          "status" in body &&
          body.status === "ready"
        ) {
          res.setHeader("content-type", "application/json");
          res.end(
            JSON.stringify({
              data: { service: audit ? "audit-service" : "auth-service", status: "ready" },
              correlationId: id,
            }),
          );
          return;
        }
      } catch {
        // All upstream failures share the same public response.
      }
    }
    sendError(res, 503, "SERVICE_UNAVAILABLE", "Service unavailable");
  });

  app.useGlobalFilters({
    catch(exception: unknown, host: ArgumentsHost) {
      const status = exception instanceof HttpException ? exception.getStatus() : 503;
      const response = host.switchToHttp().getResponse<ServerResponse>();
      if (status === 404) return sendError(response, status, "NOT_FOUND", "Resource not found");
      if (status >= 500)
        return sendError(response, 503, "SERVICE_UNAVAILABLE", "Service unavailable");
      sendError(response, status, "BAD_REQUEST", "Invalid request");
    },
  });
}
