import {
  AiError,
  BudgetExhaustedAiError,
  NonRetryableAiError,
  RateLimitedAiError,
  RetryableAiError,
  TimeoutAiError,
  ValidationAiError,
} from "./errors";

// Structural classification only: works on OpenAI, Anthropic, Kindwise (fetch), Cloudinary and Node
// network errors without importing any SDK.

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | undefined => (v && typeof v === "object" ? (v as Rec) : undefined);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

const NETWORK_CODES = new Set([
  "ECONNRESET", "ECONNREFUSED", "ECONNABORTED", "ENOTFOUND", "EAI_AGAIN", "EPIPE", "ENETUNREACH",
  "EHOSTUNREACH", "UND_ERR_SOCKET", "UND_ERR_BODY_TIMEOUT",
]);
const TIMEOUT_CODES = new Set(["ETIMEDOUT", "ESOCKETTIMEDOUT", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT"]);
const TOO_LONG_CODES = new Set(["context_length_exceeded", "string_above_max_length", "request_too_large", "payload_too_large"]);
const TOO_LONG_RE =
  /maximum context length|context length|context window|prompt is too long|input is too long|too many tokens|string too long|above max(imum)? length|reduce the length|request too large|payload too large|file size too large/i;

function header(err: Rec, name: string): string | undefined {
  for (const holder of [err.headers, rec(err.response)?.headers]) {
    if (!holder) continue;
    const h = holder as { get?: (n: string) => string | null };
    if (typeof h.get === "function") {
      const v = h.get(name);
      if (v != null) return String(v);
    } else {
      const r = rec(holder);
      if (!r) continue;
      for (const k of Object.keys(r)) if (k.toLowerCase() === name) return String(r[k]);
    }
  }
  return undefined;
}

/** Retry-After header value -> milliseconds (delta-seconds or HTTP-date forms). */
export function parseRetryAfterMs(raw: string | undefined, nowMs = Date.now()): number | undefined {
  if (!raw) return undefined;
  const t = raw.trim();
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(parseFloat(t) * 1000);
  const when = Date.parse(t);
  return Number.isNaN(when) ? undefined : Math.max(0, when - nowMs);
}

function retryAfterOf(err: Rec, nowMs: number): number | undefined {
  const ms = header(err, "retry-after-ms");
  if (ms && /^\d+(\.\d+)?$/.test(ms.trim())) return Math.round(parseFloat(ms));
  return parseRetryAfterMs(header(err, "retry-after"), nowMs) ?? num(err.retryAfterMs) ?? num(err.retryAfter);
}

export interface ClassifyOptions {
  vendor?: string;
  nowMs?: number;
}

/** Maps any thrown value to the AiError taxonomy. AiErrors pass through unchanged. */
export function classifyVendorError(err: unknown, opts: ClassifyOptions = {}): AiError {
  if (err instanceof AiError) return err;
  const nowMs = opts.nowMs ?? Date.now();
  const vendor = opts.vendor;
  const e = rec(err) ?? {};
  const inner = rec(e.error); // OpenAI/Anthropic nest { error: { type, code, message } }
  const innerInner = rec(inner?.error);
  const name = str(e.name) ?? "";
  const message = str(e.message) ?? (typeof err === "string" ? err : "AI vendor error");
  const status =
    num(e.status) ?? num(e.statusCode) ?? num(e.http_code) ?? num(rec(e.response)?.status) ?? num(inner?.http_code) ?? num(inner?.status);
  const code = str(e.code) ?? str(inner?.code) ?? str(rec(e.cause)?.code);
  const type = str(inner?.type) ?? str(innerInner?.type) ?? str(e.type);
  // Providers echo (a masked copy of) the API key in 401 messages: never let a key-shaped token travel in an error message.
  const detail = [message, str(inner?.message), str(innerInner?.message)].filter(Boolean).join(" | ").replace(/(?:sk|rk|pk)-[A-Za-z0-9_-]{6,}/g, "[redacted-key]");
  const base = { vendor, cause: err };

  if (name === "TimeoutError" || name === "APIConnectionTimeoutError" || (code && TIMEOUT_CODES.has(code))) {
    return new TimeoutAiError(detail, base);
  }
  if (name === "AbortError" || name === "APIUserAbortError" || code === "ABORT_ERR") {
    return new NonRetryableAiError(detail, { ...base, code: "ai_aborted", httpStatus: 499 });
  }

  const statusAllowsTooLong = status === undefined || status === 400 || status === 413 || status === 422;
  if (statusAllowsTooLong && ((code && TOO_LONG_CODES.has(code)) || status === 413 || TOO_LONG_RE.test(detail))) {
    return new NonRetryableAiError(detail, { ...base, code: "ai_content_too_large", httpStatus: 413 });
  }

  if (code === "insufficient_quota" || type === "insufficient_quota" || type === "billing_error") {
    return new BudgetExhaustedAiError(detail, base);
  }
  if (status === 429 || type === "rate_limit_error" || code === "rate_limit_exceeded") {
    return new RateLimitedAiError(detail, { ...base, retryAfterMs: retryAfterOf(e, nowMs) ?? 1000 });
  }

  if (status !== undefined) {
    if (status === 408) return new TimeoutAiError(detail, base);
    if (status === 409) return new RetryableAiError(detail, { ...base, code: "ai_conflict" });
    if (status === 401 || status === 403) return new NonRetryableAiError(detail, { ...base, code: "ai_misconfigured" });
    if (status === 404) return new NonRetryableAiError(detail, { ...base, code: "ai_not_found" });
    if (status === 400 || status === 422) return new ValidationAiError(detail, { ...base, code: "ai_invalid_request", httpStatus: 502 });
    if (status >= 500) return new RetryableAiError(detail, { ...base, retryAfterMs: retryAfterOf(e, nowMs) });
    if (status >= 400) return new NonRetryableAiError(detail, { ...base, code: "ai_unknown" });
  }
  if (type === "overloaded_error" || type === "api_error" || type === "server_error") return new RetryableAiError(detail, base);

  if (
    (code && NETWORK_CODES.has(code)) ||
    name === "APIConnectionError" ||
    (name === "TypeError" && /fetch failed|network|socket|terminated/i.test(message)) ||
    /\b(ECONNRESET|socket hang up|network error|connection error)\b/i.test(message)
  ) {
    return new RetryableAiError(detail, base);
  }

  return new NonRetryableAiError(detail, { ...base, code: "ai_unknown" });
}

/** True when the error means "the batch/content was too big" (halve and retry, don't back off). */
export function isContentTooLong(err: unknown): boolean {
  return classifyVendorError(err).code === "ai_content_too_large";
}
