// Module 14.2 - the single source for the SRS 5.22a error contract. Extends (does NOT fork)
// lib/api-error.ts: that file's ApiError *interface* + parseApiError are the wire/client side;
// this file is the server side (throwable class, factories, serializer). The class's `code` is
// written to the wire `error` key (a rename); `meta` keys are spread at the TOP LEVEL, so
// retryAfterSeconds is top-level exactly as parseApiError / lib/rate-limit/response.ts expect.
import { NextResponse } from "next/server";
import { parseApiError, type ApiError as ApiErrorBody } from "./api-error";

export { parseApiError };
export type { ApiErrorBody };

export class ApiError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly status: number;
  readonly meta?: Record<string, unknown>;
  constructor(code: string, message: string, retryable: boolean, status: number, meta?: Record<string, unknown>) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.retryable = retryable;
    this.status = status;
    this.meta = meta;
  }
}

export const validationError = (message = "Some fields are invalid.", fieldErrors?: Record<string, string[]>, code = "validation_error", status = 400) =>
  new ApiError(code, message, false, status, fieldErrors ? { fieldErrors } : undefined);
export const stateConflict = (code: string, message: string, status = 409, meta?: Record<string, unknown>) =>
  new ApiError(code, message, false, status, meta);
export const rateLimited = (retryAfterSeconds: number, message?: string) => {
  const n = Math.max(1, Math.ceil(retryAfterSeconds));
  return new ApiError("rate_limited", message ?? `Too many requests. Try again in ${n} second${n === 1 ? "" : "s"}.`, true, 429, {
    retryAfterSeconds: n,
  });
};
export const vendorFailure = (message = "A service we depend on is unavailable. Please try again.", code = "vendor_failure") =>
  new ApiError(code, message, true, 502);
export const authError = (code = "unauthorized", message = "You need to sign in to continue.", status: 401 | 403 = 401) =>
  new ApiError(code, message, false, status);
// Spec-named aliases (14.2 Master Prompt step 1c).
export const stateConflictError = stateConflict;
export const rateLimitError = rateLimited;
export const vendorFailureError = vendorFailure;
export const internalError = () => new ApiError("internal_error", "Something went wrong on our end — this has been reported.", false, 500);
export const notFoundError = (message = "That item could not be found.") => new ApiError("not_found", message, false, 404);
export const payloadTooLarge = (message = "The request is too large.") => new ApiError("payload_too_large", message, false, 413);

const RESERVED = new Set(["error", "message", "retryable"]);

/** Wire body for an ApiError: {error, message, retryable, ...meta} (core keys cannot be overridden). */
export function toBody(e: ApiError): ApiErrorBody {
  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e.meta ?? {})) if (!RESERVED.has(k)) extra[k] = v;
  return { error: e.code, message: e.message, retryable: e.retryable, ...extra };
}

type Maybe = { name?: unknown; code?: unknown; issues?: unknown };

/**
 * SQLSTATE 22021 (invalid byte sequence for encoding "UTF8": a NUL in a TEXT column) surfaced by Prisma 7 + driver adapters inside P2010 / P2039 etc.
 * A-010: a NUL inside a JSON string written to a jsonb column is the sibling SQLSTATE 22P05 (unsupported Unicode escape sequence); same client mistake, same 400.
 */
export function isNulByteDbError(err: unknown): boolean {
  const meta = (err as { meta?: { driverAdapterError?: { cause?: { originalCode?: string } } } } | null)?.meta;
  const code = meta?.driverAdapterError?.cause?.originalCode;
  return code === "22021" || code === "22P05";
}

/** Classify any thrown value into a safe ApiError. Never copies raw messages of unknown errors. */
export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  const e = (err ?? {}) as Maybe;
  if (e.name === "ZodError" && Array.isArray(e.issues)) {
    const fieldErrors: Record<string, string[]> = {};
    for (const i of e.issues as { path?: unknown[]; message?: string }[]) {
      const key = (i.path ?? []).map(String).join(".") || "_form";
      (fieldErrors[key] ??= []).push(String(i.message ?? "Invalid value"));
    }
    return validationError("Some fields are invalid.", fieldErrors);
  }
  if (err instanceof SyntaxError && /JSON|Unexpected (token|end)/i.test(err.message)) {
    return validationError("The request body is not valid JSON.", undefined, "invalid_json");
  }
  if (typeof e.code === "string" && /^P\d{4}$/.test(e.code)) {
    // Audit C-003: Postgres cannot store NUL (0x00) in text. A client-supplied "\u0000" in any free-text field is a bad request, not a 500.
    if (isNulByteDbError(err)) return validationError("Text fields cannot contain null characters.", undefined, "invalid_input");
    switch (e.code) {
      case "P2002": return stateConflict("already_exists", "That record already exists.", 409);
      case "P2025": return notFoundError();
      case "P2034": return new ApiError("conflict_retry", "The request conflicted with another change. Please try again.", true, 409);
      case "P2028": case "P1001": case "P1002": case "P1008": case "P1017": case "P2024":
        return new ApiError("service_busy", "The service is busy. Please try again shortly.", true, 503);
      default: return internalError();
    }
  }
  return internalError();
}

export function createErrorResponse(err: ApiError | Error | unknown, extraHeaders?: Record<string, string>): NextResponse {
  const e = toApiError(err);
  const headers: Record<string, string> = { ...extraHeaders };
  if (typeof e.meta?.retryAfterSeconds === "number") headers["Retry-After"] = String(e.meta.retryAfterSeconds);
  return NextResponse.json(toBody(e), { status: e.status, headers });
}
