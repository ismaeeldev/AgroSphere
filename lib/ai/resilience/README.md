# lib/ai/resilience

Shared, dependency-free resilience helpers for every AgroSphere AI module (RAG, chat, diagnosis, moderation).
Import from `@/lib/ai/resilience`. Pure TypeScript, per-process in-memory state only, runs under `tsx`.
Tests: `node_modules/.bin/tsx --test lib/ai/resilience/resilience.test.ts`.

## Helpers

| Helper | Purpose |
| --- | --- |
| `AiError` and subclasses `RetryableAiError`, `NonRetryableAiError`, `RateLimitedAiError` (`retryAfterMs`), `BudgetExhaustedAiError`, `TimeoutAiError`, `ValidationAiError` | Typed errors with `retryable`, stable `code`, friendly `userMessage` (no vendor text), `httpStatus`, optional `vendor`/`retryAfterMs`/`cause`. Codes: `ai_unavailable`, `ai_rate_limited`, `ai_timeout`, `ai_budget_exhausted`, `ai_invalid_request`, `ai_content_too_large`, `ai_misconfigured`, `ai_not_found`, `ai_conflict`, `ai_validation`, `ai_circuit_open`, `ai_aborted`, `ai_unknown`. |
| `classifyVendorError(err, {vendor})` | Structural mapping of OpenAI / Anthropic / Kindwise / Cloudinary / fetch / Node network / abort errors and HTTP statuses to the taxonomy. 400 and 422 never retry; 408, 409, 429 and 5xx do (except `insufficient_quota`, which is budget exhausted). Context-length errors become `ai_content_too_large`. Reads `Retry-After` and `retry-after-ms`. |
| `withTimeout(fn(signal), ms, {signal})` | Deadline plus AbortController propagation (timeout or parent abort aborts the signal handed to `fn`); timer and listener always cleaned up. |
| `withRetry(fn(attempt), opts)` | Exponential backoff with full jitter, `maxAttempts`, `maxElapsedMs`, honours `Retry-After`/`retryAfterMs` as a floor (fails fast if longer than `maxRetryAfterMs`), never retries non-retryable or `ai_circuit_open`, `onRetry`, injectable `sleep`/`random`/`now`. |
| `CircuitBreaker`, `getBreaker(vendor)`, `withBreaker(vendor, fn)`, `resetBreakers()` | Closed / open / half-open with failure-rate window, cool-down, single probe, injectable clock. Open throws a fast `RetryableAiError` (`ai_circuit_open`, with `retryAfterMs`). Only retryable (health) failures count. |
| `Semaphore`, `pLimit(n)`, `mapLimit(items, n, fn)` | Bounded concurrency, FIFO, ordered results. |
| `batchByTokenBudget(items, estimate, maxTokens, maxItems)` | Order-preserving batches; an oversize single item gets its own batch. |
| `splitBatchOnTooLarge(batch, run)` | On `ai_content_too_large`, halves the batch recursively and concatenates results in order; a single oversize item throws. |
| `safeJson(text)` | Never throws. Returns `{ok:true,value,repaired}` or `{ok:false,error}`. Strips code fences and trailing commas, extracts the first balanced object/array (string-aware). |
| `estimateTokens(text, {safetyMargin})` | `ceil(chars/4 * (1+margin))`, default margin 0.1. |
| `toApiErrorResponse(err)` / `toResponse(err)` | `{ status, body: {error: code, message}, headers: {"Retry-After"?} }`. No stacks, vendor text or causes. `toResponse` builds a `Response` for route handlers. |
| `idempotencyKey(...parts)` | sha256-based 32-hex stable key; object key order is irrelevant. |
| `AI_POLICIES`, `retryOptionsFor`, `callWithPolicy(policy, fn(signal, attempt))` | Recommended defaults and the standard composition `breaker(retry(timeout(fn)))`. |

## Standard policy table (`AI_POLICIES`)

| Policy | Vendor key | Timeout | Retries | Backoff base / cap | Total cap | Breaker (rate / min calls / window / cool-down) |
| --- | --- | --- | --- | --- | --- | --- |
| `openaiEmbeddings` | openai | 20s | 4 | 500ms / 8s | 90s | 50% / 6 / 60s / 30s |
| `chatCompletion` (first token) | openai | 15s | 2 | 300ms / 2s | 25s | 50% / 6 / 60s / 30s |
| `chatFallbackAnthropic` | anthropic | 15s | 1 | 300ms / 2s | 20s | 50% / 5 / 60s / 30s |
| `kindwise` | kindwise | 25s | 2 | 1s / 6s | 70s | 50% / 5 / 60s / 45s |
| `cloudinaryUpload` | cloudinary | 60s | 3 | 1s / 10s | 150s | 50% / 5 / 60s / 30s |
| `moderation` | openai | 8s | 1 | 250ms / 1s | 12s | 50% / 8 / 60s / 20s |

Note: `chatCompletion` and `moderation` share the `openai` breaker with embeddings. Give embeddings their own
key if you want an embeddings outage not to block chat (pass a different `vendor` in a cloned policy).

## Usage

### Chat streaming (retry only until the first token)

```ts
import { AI_POLICIES, callWithPolicy, toResponse } from "@/lib/ai/resilience";

// Retries/timeouts cover opening the stream and pulling the FIRST delta. Never retry after bytes were sent.
const { first, rest } = await callWithPolicy(AI_POLICIES.chatCompletion, async (signal) => {
  const stream = await openai.chat.completions.create({ model, stream: true, messages }, { signal });
  const it = stream[Symbol.asyncIterator]();
  const first = await it.next(); // timeout covers time-to-first-token
  return { first, rest: it };
});
// on failure: catch (e) { return toResponse(e); }  -> 429/503/504 JSON with a friendly message
```

### Embedding batches

```ts
import { AI_POLICIES, batchByTokenBudget, callWithPolicy, estimateTokens, mapLimit, splitBatchOnTooLarge } from "@/lib/ai/resilience";

const batches = batchByTokenBudget(chunks, (c) => estimateTokens(c), 7000, 96);
const vectors = (await mapLimit(batches, 3, (batch) =>
  splitBatchOnTooLarge(batch, (b) =>
    callWithPolicy(AI_POLICIES.openaiEmbeddings, async (signal) => {
      const res = await client.embeddings.create({ model, input: [...b] }, { signal });
      return res.data.sort((x, y) => x.index - y.index).map((d) => d.embedding);
    }),
  ),
)).flat();
```

### Kindwise

```ts
const result = await callWithPolicy(AI_POLICIES.kindwise, async (signal) => {
  const res = await fetch(url, { method: "POST", body, headers, signal });
  if (!res.ok) throw Object.assign(new Error("kindwise"), { status: res.status, headers: res.headers });
  return res.json();
});
```

### Cloudinary upload

```ts
const uploaded = await callWithPolicy(AI_POLICIES.cloudinaryUpload, (signal) =>
  uploadAuthenticated(file, { signal }), // Cloudinary errors expose http_code, classified automatically
);
// Dedup side effects across retries/Inngest replays:
const publicId = idempotencyKey("diagnosis-upload", tenantId, requestId);
```

### Parsing LLM JSON

```ts
const parsed = safeJson<{ flagged: boolean }>(text);
if (!parsed.ok) throw new ValidationAiError("Unparseable model output");
```

## Notes

- Place the breaker OUTSIDE retries (as `callWithPolicy` does) so one logical call is one breaker outcome.
- Breaker state is per process (per serverless instance); it is a local fast-fail, not a global switch.
- `withRetry` rethrows the classified `AiError` (original is on `.cause`); catch `AiError` and use `toApiErrorResponse`.
- Do not log `err.message` to users; it can contain vendor text. Use `err.userMessage`.
