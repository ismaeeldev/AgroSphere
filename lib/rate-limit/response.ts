// Module 14.1 - the standard 429 (lib/api-error.ts ApiError shape + Retry-After header).
export function rateLimitedBody(retryAfterSeconds: number, message?: string) {
  const n = Math.max(1, Math.ceil(retryAfterSeconds));
  return {
    error: "rate_limited",
    message: message ?? `Too many requests. Try again in ${n} second${n === 1 ? "" : "s"}.`,
    retryable: true,
    retryAfterSeconds: n,
  };
}

export function rateLimitedResponse(retryAfterSeconds: number, message?: string): Response {
  const body = rateLimitedBody(retryAfterSeconds, message);
  return new Response(JSON.stringify(body), {
    status: 429,
    headers: { "content-type": "application/json", "Retry-After": String(body.retryAfterSeconds) },
  });
}
