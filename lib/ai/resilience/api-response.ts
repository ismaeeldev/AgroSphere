import { classifyVendorError } from "./classify";
import type { AiErrorCode } from "./errors";

export interface ApiErrorResponse {
  status: number;
  body: { error: AiErrorCode; message: string; retryable: boolean };
  /** Present only when a Retry-After header applies (value in whole seconds). */
  headers: { "Retry-After"?: string };
}

/**
 * Converts any thrown value to a stable, safe route response. Never includes stack traces, vendor
 * messages or causes; `message` is the friendly userMessage.
 */
export function toApiErrorResponse(err: unknown): ApiErrorResponse {
  const e = classifyVendorError(err);
  const headers: ApiErrorResponse["headers"] = {};
  if (e.retryAfterMs !== undefined && (e.code === "ai_rate_limited" || e.code === "ai_circuit_open" || e.code === "ai_unavailable")) {
    headers["Retry-After"] = String(Math.max(1, Math.ceil(e.retryAfterMs / 1000)));
  }
  return { status: e.httpStatus, body: { error: e.code, message: e.userMessage, retryable: e.retryable }, headers };
}

/** Convenience for Next route handlers: `return toResponse(err)`. */
export function toResponse(err: unknown): Response {
  const r = toApiErrorResponse(err);
  return new Response(JSON.stringify(r.body), {
    status: r.status,
    headers: { "Content-Type": "application/json", ...r.headers },
  });
}
