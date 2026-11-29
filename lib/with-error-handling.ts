// Module 14.2 - STANDING REQUIREMENT: every exported HTTP handler in app/api/** is wrapped with
// withErrorHandling (enforced by the honesty scan). It catches ONLY uncaught exceptions; success
// responses and the handler's own error responses (CSRF 403, guard responses, Response objects
// of any kind incl. streams) pass through untouched. Composition: it sits OUTSIDE withCsrfCheck:
//   export const POST = withErrorHandling(withCsrfCheck(sub, async (req) => { ...guards... }));
import { NextResponse } from "next/server";
import { ApiError, internalError, toApiError, toBody } from "./errors";
import { logServerError, redact, reportError, type ErrorContext } from "./error-reporting";
import { assertBodyWithinCap, capUndeclaredJsonBody } from "./body-limit"; // L-8: JSON body cap (1 MB, 64 KB on auth routes) before the handler reads anything
import { resolveRequestId, withRequestLogging } from "./logger"; // Module 14.3: request_start/request_end lines around every wrapped handler

const CONTROL_FLOW_DIGESTS = [
  "NEXT_REDIRECT",
  "NEXT_HTTP_ERROR_FALLBACK",
  "NEXT_NOT_FOUND",
  "DYNAMIC_SERVER_USAGE",
  "BAILOUT_TO_CLIENT_SIDE_RENDERING",
  "NEXT_PRERENDER_INTERRUPTED",
];

/** True for Next.js control-flow exceptions (redirect/notFound/forbidden/dynamic bailouts). */
export function isNextControlFlow(err: unknown): boolean {
  if (err === null || typeof err !== "object") return false;
  const digest = (err as { digest?: unknown }).digest;
  if (typeof digest === "string" && CONTROL_FLOW_DIGESTS.some((d) => digest.startsWith(d))) return true;
  const msg = (err as { message?: unknown }).message;
  return (err as { name?: unknown }).name === "DynamicServerError" || (typeof msg === "string" && msg.startsWith("Dynamic server usage"));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyHandler = (req: any, ...rest: any[]) => any;

function requestContext(req: unknown): ErrorContext {
  const r = req as Request | undefined;
  let route = "unknown";
  try {
    route = redact(new URL(r!.url).pathname);
  } catch {}
  const h = r?.headers;
  return {
    requestId: resolveRequestId(req), // single source shared with the request logger (14.3)
    route,
    method: r?.method,
    tenantId: h?.get?.("x-tenant-id") ?? h?.get?.("x-tenant-subdomain") ?? null,
    source: "server",
  };
}

export function withErrorHandling<H extends AnyHandler>(handler: H): H {
  const wrapped = async (req: unknown, ...rest: unknown[]) => {
    try {
      assertBodyWithinCap(req);
      await capUndeclaredJsonBody(req);
      return await handler(req, ...rest);
    } catch (err) {
      if (isNextControlFlow(err)) throw err;
      const ctx = requestContext(req);
      const apiErr = toApiError(err);
      const unexpected = !(err instanceof ApiError) && apiErr.status >= 500;
      if (unexpected || (err instanceof ApiError && err.status >= 500)) {
        try {
          logServerError(err, ctx);
        } catch {}
        reportError(err, ctx);
      }
      const body = apiErr.code === "internal_error" ? { ...toBody(internalError()), requestId: ctx.requestId } : toBody(apiErr);
      const headers: Record<string, string> = { "x-request-id": ctx.requestId as string };
      if (typeof apiErr.meta?.retryAfterSeconds === "number") headers["Retry-After"] = String(apiErr.meta.retryAfterSeconds);
      return NextResponse.json(body, { status: apiErr.status, headers });
    }
  };
  return withRequestLogging(wrapped as unknown as H); // 14.3: logs outside the catch, so a caught 500 is logged as status 500
}
