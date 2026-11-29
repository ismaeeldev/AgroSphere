// Typed error taxonomy shared by every AI module. Pure, dependency-free.
// `userMessage` is always safe to show a farmer/tenant: it never contains raw vendor text.

export type AiErrorCode =
  | "ai_unavailable" // vendor 5xx / overloaded / network failure
  | "ai_rate_limited"
  | "ai_timeout"
  | "ai_budget_exhausted"
  | "ai_invalid_request" // 400/422: we built a bad request
  | "ai_content_too_large" // 413 / context length exceeded
  | "ai_misconfigured" // 401/403 vendor auth or missing key
  | "ai_not_found"
  | "ai_conflict"
  | "ai_validation" // our own output/input validation
  | "ai_circuit_open"
  | "ai_aborted" // caller cancelled
  | "ai_unknown";

export interface AiErrorInit {
  code: AiErrorCode;
  retryable: boolean;
  httpStatus: number;
  userMessage?: string;
  vendor?: string;
  retryAfterMs?: number;
  cause?: unknown;
}

const DEFAULT_USER_MESSAGES: Record<AiErrorCode, string> = {
  ai_unavailable: "The AI service is temporarily unavailable. Please try again in a moment.",
  ai_rate_limited: "The AI service is busy right now. Please try again shortly.",
  ai_timeout: "The AI service took too long to respond. Please try again.",
  ai_budget_exhausted: "AI usage limit has been reached for now. Please try again later.",
  ai_invalid_request: "We could not process that request. Please adjust it and try again.",
  ai_content_too_large: "That content is too large to process. Please shorten it and try again.",
  ai_misconfigured: "The AI service is not available right now. Please try again later.",
  ai_not_found: "The AI service could not find what it needed. Please try again later.",
  ai_conflict: "The AI service was busy with a conflicting request. Please try again.",
  ai_validation: "The request was not valid. Please check it and try again.",
  ai_circuit_open: "The AI service is recovering from problems. Please try again in a moment.",
  ai_aborted: "The request was cancelled.",
  ai_unknown: "Something went wrong with the AI service. Please try again.",
};

export function defaultUserMessage(code: AiErrorCode): string {
  return DEFAULT_USER_MESSAGES[code];
}

export class AiError extends Error {
  readonly code: AiErrorCode;
  readonly retryable: boolean;
  readonly httpStatus: number;
  readonly userMessage: string;
  readonly vendor?: string;
  readonly retryAfterMs?: number;

  constructor(message: string, init: AiErrorInit) {
    // Providers echo (a masked copy of) the API key in 401 messages: a key-shaped token never travels in an error message.
    super(String(message).replace(/(?:sk|rk|pk)-[A-Za-z0-9_-]{6,}/g, "[redacted-key]"), init.cause !== undefined ? { cause: init.cause } : undefined);
    this.name = new.target.name;
    this.code = init.code;
    this.retryable = init.retryable;
    this.httpStatus = init.httpStatus;
    this.userMessage = init.userMessage ?? DEFAULT_USER_MESSAGES[init.code];
    this.vendor = init.vendor;
    this.retryAfterMs = init.retryAfterMs;
  }
}

type SubInit = Partial<Omit<AiErrorInit, "retryable">>;

export class RetryableAiError extends AiError {
  constructor(message: string, init: SubInit = {}) {
    super(message, { code: "ai_unavailable", httpStatus: 503, ...init, retryable: true });
  }
}

export class NonRetryableAiError extends AiError {
  constructor(message: string, init: SubInit = {}) {
    super(message, { code: "ai_invalid_request", httpStatus: 502, ...init, retryable: false });
  }
}

export class RateLimitedAiError extends AiError {
  declare readonly retryAfterMs: number;
  constructor(message: string, init: SubInit & { retryAfterMs: number }) {
    super(message, { code: "ai_rate_limited", httpStatus: 429, ...init, retryable: true });
  }
}

export class BudgetExhaustedAiError extends AiError {
  constructor(message: string, init: SubInit = {}) {
    super(message, { code: "ai_budget_exhausted", httpStatus: 429, ...init, retryable: false });
  }
}

export class TimeoutAiError extends AiError {
  constructor(message: string, init: SubInit = {}) {
    super(message, { code: "ai_timeout", httpStatus: 504, ...init, retryable: true });
  }
}

export class ValidationAiError extends AiError {
  constructor(message: string, init: SubInit = {}) {
    super(message, { code: "ai_validation", httpStatus: 422, ...init, retryable: false });
  }
}

export function isAiError(e: unknown): e is AiError {
  return e instanceof AiError;
}
