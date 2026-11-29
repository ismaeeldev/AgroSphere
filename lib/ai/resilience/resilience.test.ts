import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import {
  AI_POLICIES, AiError, BudgetExhaustedAiError, CircuitBreaker, NonRetryableAiError, RateLimitedAiError, RetryableAiError,
  Semaphore, TimeoutAiError, ValidationAiError, batchByTokenBudget, callWithPolicy, classifyVendorError, estimateTokens,
  getBreaker, idempotencyKey, mapLimit, pLimit, resetBreakers, safeJson, splitBatchOnTooLarge, toApiErrorResponse,
  withBreaker, withRetry, withTimeout, parseRetryAfterMs,
} from "./index";

const http = (status: number, extra: Record<string, unknown> = {}) => Object.assign(new Error(`http ${status} secret-vendor-text`), { status, ...extra });
const noSleep = async () => {};

describe("errors / classifyVendorError", () => {
  it("taxonomy flags", () => {
    assert.equal(new RetryableAiError("x").retryable, true);
    assert.equal(new NonRetryableAiError("x").retryable, false);
    const r = new RateLimitedAiError("x", { retryAfterMs: 5 });
    assert.equal(r.retryAfterMs, 5);
    assert.equal(r.httpStatus, 429);
    assert.equal(new BudgetExhaustedAiError("x").retryable, false);
    assert.equal(new TimeoutAiError("x").code, "ai_timeout");
    assert.equal(new ValidationAiError("x").httpStatus, 422);
    assert.ok(new TimeoutAiError("x") instanceof AiError);
    assert.equal(new TimeoutAiError("x").name, "TimeoutAiError");
  });
  it("maps HTTP statuses", () => {
    const c = (s: number) => classifyVendorError(http(s));
    assert.equal(c(400).code, "ai_invalid_request");
    assert.equal(c(401).code, "ai_misconfigured");
    assert.equal(c(403).retryable, false);
    assert.equal(c(404).code, "ai_not_found");
    assert.equal(c(408).code, "ai_timeout");
    assert.equal(c(408).retryable, true);
    assert.equal(c(409).retryable, true);
    assert.equal(c(413).code, "ai_content_too_large");
    assert.equal(c(422).retryable, false);
    assert.equal(c(429).code, "ai_rate_limited");
    for (const s of [500, 502, 503, 529]) assert.equal(c(s).retryable, true);
    assert.equal(c(418).retryable, false);
  });
  it("429 reads Retry-After (headers object, Headers, ms header, date)", () => {
    assert.equal((classifyVendorError(http(429, { headers: { "Retry-After": "3" } })) as RateLimitedAiError).retryAfterMs, 3000);
    assert.equal(classifyVendorError(http(429, { headers: new Headers({ "retry-after-ms": "250" }) })).retryAfterMs, 250);
    assert.equal(classifyVendorError(http(429)).retryAfterMs, 1000);
    assert.equal(parseRetryAfterMs("Wed, 21 Oct 2026 07:28:10 GMT", Date.parse("Wed, 21 Oct 2026 07:28:00 GMT")), 10_000);
    assert.equal(parseRetryAfterMs("junk"), undefined);
  });
  it("insufficient_quota is budget exhausted, not retryable", () => {
    const e = classifyVendorError(http(429, { code: "insufficient_quota" }));
    assert.ok(e instanceof BudgetExhaustedAiError);
    assert.equal(e.retryable, false);
    assert.equal(classifyVendorError(http(429, { error: { type: "billing_error" } })).code, "ai_budget_exhausted");
  });
  it("content-too-long variants", () => {
    assert.equal(classifyVendorError(http(400, { code: "context_length_exceeded" })).code, "ai_content_too_large");
    assert.equal(classifyVendorError(http(400, { error: { type: "invalid_request_error", message: "prompt is too long: 250000 tokens" } })).code, "ai_content_too_large");
    assert.equal(classifyVendorError(new Error("This model's maximum context length is 8192 tokens")).code, "ai_content_too_large");
    assert.equal(classifyVendorError(http(500, { message: "maximum context length" })).code, "ai_unavailable");
  });
  it("network, timeout, abort", () => {
    for (const code of ["ECONNRESET", "ENOTFOUND", "EAI_AGAIN"]) {
      assert.equal(classifyVendorError(Object.assign(new Error("net"), { code })).retryable, true, code);
    }
    assert.equal(classifyVendorError(Object.assign(new Error("t"), { code: "ETIMEDOUT" })).code, "ai_timeout");
    assert.equal(classifyVendorError(Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } })).retryable, true);
    const dom = new DOMException("The operation was aborted", "AbortError");
    const a = classifyVendorError(dom);
    assert.equal(a.code, "ai_aborted");
    assert.equal(a.retryable, false);
    assert.equal(classifyVendorError(new DOMException("timed out", "TimeoutError")).code, "ai_timeout");
    assert.equal(classifyVendorError(Object.assign(new Error("x"), { name: "APIConnectionTimeoutError" })).code, "ai_timeout");
  });
  it("vendor shapes: anthropic overloaded, cloudinary http_code, unknown", () => {
    assert.equal(classifyVendorError({ error: { type: "overloaded_error", message: "Overloaded" } }).retryable, true);
    assert.equal(classifyVendorError({ message: "Invalid", http_code: 401 }).code, "ai_misconfigured");
    assert.equal(classifyVendorError({ error: { message: "x", http_code: 503 } }).retryable, true);
    assert.equal(classifyVendorError("weird").code, "ai_unknown");
    assert.equal(classifyVendorError(null).retryable, false);
  });
  it("passes AiErrors through and never leaks vendor text in userMessage", () => {
    const e = new RetryableAiError("x");
    assert.equal(classifyVendorError(e), e);
    const mapped = classifyVendorError(http(500));
    assert.ok(!mapped.userMessage.includes("secret-vendor-text"));
  });
});

describe("withTimeout", () => {
  it("resolves and clears the timer", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      assert.equal(await withTimeout(async () => 7, 1000), 7);
      mock.timers.tick(5000); // nothing left to fire
    } finally { mock.timers.reset(); }
  });
  it("times out and aborts the signal passed to fn", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      let sig: AbortSignal | undefined;
      const p = withTimeout((s) => { sig = s; return new Promise(() => {}); }, 1000, { vendor: "openai" });
      mock.timers.tick(1000);
      await assert.rejects(p, (e: unknown) => e instanceof TimeoutAiError && e.retryable && e.vendor === "openai");
      assert.equal(sig?.aborted, true);
    } finally { mock.timers.reset(); }
  });
  it("propagates parent abort and removes listener", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      const parent = new AbortController();
      let sig: AbortSignal | undefined;
      const p = withTimeout((s) => { sig = s; return new Promise(() => {}); }, 1000, { signal: parent.signal });
      parent.abort();
      await assert.rejects(p, (e: unknown) => e instanceof AiError && e.code === "ai_aborted");
      assert.equal(sig?.aborted, true);
      const done = withTimeout(async () => 1, 1000, { signal: new AbortController().signal });
      assert.equal(await done, 1);
    } finally { mock.timers.reset(); }
  });
  it("rejects immediately when already aborted, and surfaces fn errors / sync throws", async () => {
    const ac = new AbortController();
    ac.abort();
    await assert.rejects(withTimeout(async () => 1, 10, { signal: ac.signal }), (e: unknown) => (e as AiError).code === "ai_aborted");
    await assert.rejects(withTimeout(async () => { throw new Error("boom"); }, 1000), /boom/);
    await assert.rejects(withTimeout(() => { throw new Error("sync"); }, 1000), /sync/);
  });
});

describe("withRetry", () => {
  it("retries retryable errors with full-jitter exponential delays", async () => {
    const delays: number[] = [];
    let n = 0;
    const out = await withRetry(async () => { if (++n < 4) throw http(503); return "ok"; }, {
      maxAttempts: 5, baseDelayMs: 100, maxDelayMs: 10_000, random: () => 0.5, sleep: async (ms) => { delays.push(ms); },
    });
    assert.equal(out, "ok");
    assert.deepEqual(delays, [50, 100, 200]);
  });
  it("caps backoff at maxDelayMs", async () => {
    const delays: number[] = [];
    await assert.rejects(withRetry(async () => { throw http(500); }, {
      maxAttempts: 6, baseDelayMs: 1000, maxDelayMs: 2000, random: () => 0.999, sleep: async (ms) => { delays.push(ms); },
    }));
    assert.ok(delays.every((d) => d < 2000));
    assert.equal(delays.length, 5);
  });
  it("never retries non-retryable", async () => {
    let n = 0;
    await assert.rejects(withRetry(async () => { n++; throw http(400); }, { sleep: noSleep }), (e: unknown) => e instanceof AiError && !e.retryable);
    assert.equal(n, 1);
  });
  it("throws classified error after max attempts", async () => {
    let n = 0;
    await assert.rejects(withRetry(async () => { n++; throw http(502); }, { maxAttempts: 3, sleep: noSleep }), (e: unknown) => e instanceof RetryableAiError);
    assert.equal(n, 3);
  });
  it("honours Retry-After and RateLimitedAiError.retryAfterMs as a floor", async () => {
    const delays: number[] = [];
    let n = 0;
    await withRetry(async () => {
      n++;
      if (n === 1) throw http(429, { headers: { "retry-after": "7" } });
      if (n === 2) throw new RateLimitedAiError("rl", { retryAfterMs: 4000 });
    }, { random: () => 0, sleep: async (ms) => { delays.push(ms); } });
    assert.deepEqual(delays, [7000, 4000]);
  });
  it("fails fast when Retry-After exceeds the cap or the elapsed budget", async () => {
    let n = 0;
    await assert.rejects(withRetry(async () => { n++; throw new RateLimitedAiError("rl", { retryAfterMs: 120_000 }); }, { sleep: noSleep }));
    assert.equal(n, 1);
    let t = 0;
    n = 0;
    await assert.rejects(withRetry(async () => { n++; t += 400; throw http(503); }, {
      maxAttempts: 10, baseDelayMs: 500, random: () => 0.9, maxElapsedMs: 1000, now: () => t, sleep: async (ms) => { t += ms; },
    }));
    assert.ok(n < 10);
  });
  it("calls onRetry and does not retry an open circuit; abort stops retries", async () => {
    const seen: number[] = [];
    let n = 0;
    await withRetry(async () => { if (++n < 3) throw http(500); }, { sleep: noSleep, onRetry: (c) => seen.push(c.attempt) });
    assert.deepEqual(seen, [1, 2]);
    n = 0;
    await assert.rejects(withRetry(async () => { n++; throw new RetryableAiError("open", { code: "ai_circuit_open" }); }, { sleep: noSleep }));
    assert.equal(n, 1);
    const ac = new AbortController();
    n = 0;
    await assert.rejects(withRetry(async () => { n++; ac.abort(); throw http(500); }, { signal: ac.signal, sleep: noSleep }), (e: unknown) => (e as AiError).code === "ai_aborted");
    assert.equal(n, 1);
  });
});

describe("CircuitBreaker", () => {
  const make = () => {
    let t = 0;
    const b = new CircuitBreaker("openai", { minimumCalls: 4, failureRate: 0.5, windowMs: 10_000, coolDownMs: 5000, now: () => t });
    return { b, tick: (ms: number) => { t += ms; } };
  };
  const fail = (b: CircuitBreaker) => b.execute(async () => { throw http(503); }).catch(() => {});
  const ok = (b: CircuitBreaker) => b.execute(async () => "ok");

  it("opens at failure rate after minimumCalls, then fast-fails", async () => {
    const { b } = make();
    await ok(b); await fail(b); await fail(b);
    assert.equal(b.state, "closed");
    await fail(b);
    assert.equal(b.state, "open");
    let called = false;
    await assert.rejects(b.execute(async () => { called = true; }), (e: unknown) => e instanceof RetryableAiError && e.code === "ai_circuit_open" && (e.retryAfterMs ?? 0) > 0);
    assert.equal(called, false);
  });
  it("does not count client (non-retryable) errors as failures", async () => {
    const { b } = make();
    for (let i = 0; i < 10; i++) await b.execute(async () => { throw http(400); }).catch(() => {});
    assert.equal(b.state, "closed");
  });
  it("old events fall out of the window", async () => {
    const { b, tick } = make();
    await fail(b); await fail(b); await fail(b);
    tick(11_000);
    await ok(b); await ok(b); await ok(b); await ok(b);
    assert.equal(b.state, "closed");
  });
  it("half-open allows a single probe; success closes", async () => {
    const { b, tick } = make();
    for (let i = 0; i < 4; i++) await fail(b);
    tick(5000);
    assert.equal(b.state, "half_open");
    let release!: () => void;
    const probe = b.execute(() => new Promise<string>((r) => { release = () => r("ok"); }));
    await assert.rejects(b.execute(async () => "second"), (e: unknown) => (e as AiError).code === "ai_circuit_open");
    release();
    await probe;
    assert.equal(b.state, "closed");
    await ok(b);
  });
  it("failed probe re-opens with a fresh cool-down", async () => {
    const { b, tick } = make();
    for (let i = 0; i < 4; i++) await fail(b);
    tick(5000);
    await fail(b);
    assert.equal(b.state, "open");
    tick(4999);
    assert.equal(b.state, "open");
    tick(1);
    assert.equal(b.state, "half_open");
  });
  it("registry is per vendor; withBreaker throws fast when open", async () => {
    resetBreakers();
    const a = getBreaker("kindwise", { minimumCalls: 2, failureRate: 0.5 });
    assert.equal(getBreaker("kindwise"), a);
    assert.notEqual(getBreaker("cloudinary"), a);
    for (let i = 0; i < 2; i++) await withBreaker("kindwise", async () => { throw http(500); }).catch(() => {});
    await assert.rejects(withBreaker("kindwise", async () => 1), (e: unknown) => (e as AiError).code === "ai_circuit_open");
    assert.equal(await withBreaker("cloudinary", async () => 1), 1);
    resetBreakers();
  });
});

describe("callWithPolicy", () => {
  it("composes breaker, retry and timeout", async () => {
    resetBreakers();
    let n = 0;
    const policy = { ...AI_POLICIES.kindwise, baseDelayMs: 0, maxDelayMs: 0 };
    const out = await callWithPolicy(policy, async (signal, attempt) => {
      n++;
      assert.ok(signal instanceof AbortSignal);
      if (attempt < 3) throw http(503);
      return "done";
    });
    assert.equal(out, "done");
    assert.equal(n, 3);
    resetBreakers();
  });
  it("policy constants match the recommended table", () => {
    assert.equal(AI_POLICIES.openaiEmbeddings.timeoutMs, 20_000);
    assert.equal(AI_POLICIES.openaiEmbeddings.retries, 4);
    assert.equal(AI_POLICIES.chatCompletion.timeoutMs, 15_000);
    assert.equal(AI_POLICIES.chatCompletion.retries, 2);
    assert.equal(AI_POLICIES.kindwise.timeoutMs, 25_000);
    assert.equal(AI_POLICIES.kindwise.retries, 2);
    assert.equal(AI_POLICIES.cloudinaryUpload.timeoutMs, 60_000);
    assert.equal(AI_POLICIES.cloudinaryUpload.retries, 3);
    assert.equal(AI_POLICIES.moderation.timeoutMs, 8000);
    assert.equal(AI_POLICIES.moderation.retries, 1);
  });
});

describe("concurrency and batching", () => {
  it("Semaphore bounds concurrency and releases on error", async () => {
    const sem = new Semaphore(2);
    let active = 0, peak = 0;
    const task = async () => { active++; peak = Math.max(peak, active); await new Promise((r) => setImmediate(r)); active--; };
    await Promise.all(Array.from({ length: 8 }, () => sem.run(task)));
    assert.equal(peak, 2);
    await assert.rejects(sem.run(async () => { throw new Error("x"); }));
    assert.equal(await sem.run(async () => "still works"), "still works");
    assert.throws(() => new Semaphore(0));
  });
  it("pLimit/mapLimit keep order", async () => {
    const limit = pLimit(1);
    const order: number[] = [];
    await Promise.all([1, 2, 3].map((n) => limit(async () => { order.push(n); })));
    assert.deepEqual(order, [1, 2, 3]);
    assert.deepEqual(await mapLimit([3, 1, 2], 2, async (n) => { await new Promise((r) => setTimeout(r, n)); return n * 2; }), [6, 2, 4]);
  });
  it("batchByTokenBudget respects token and item limits and order", () => {
    const items = ["aaaa", "bbbb", "cccc", "dddd", "eeee"];
    assert.deepEqual(batchByTokenBudget(items, () => 10, 25, 10), [["aaaa", "bbbb"], ["cccc", "dddd"], ["eeee"]]);
    assert.deepEqual(batchByTokenBudget(items, () => 1, 100, 2).map((b) => b.length), [2, 2, 1]);
    assert.deepEqual(batchByTokenBudget(["x", "HUGE", "y"], (s) => (s === "HUGE" ? 999 : 1), 10, 5), [["x"], ["HUGE"], ["y"]]);
    assert.deepEqual(batchByTokenBudget([], () => 1, 1, 1), []);
    assert.throws(() => batchByTokenBudget([1], () => 1, 0, 1));
  });
  it("splitBatchOnTooLarge halves on content-too-long and keeps order", async () => {
    const calls: number[] = [];
    const run = async (b: readonly number[]) => {
      calls.push(b.length);
      if (b.length > 2) throw http(400, { code: "context_length_exceeded" });
      return b.map((n) => n * 10);
    };
    assert.deepEqual(await splitBatchOnTooLarge([1, 2, 3, 4, 5, 6, 7], run), [10, 20, 30, 40, 50, 60, 70]);
    assert.deepEqual(calls, [7, 4, 2, 2, 3, 2, 1]);
  });
  it("splitBatchOnTooLarge fails on a single oversize item and rethrows other errors", async () => {
    await assert.rejects(splitBatchOnTooLarge([1], async () => { throw http(413); }), (e: unknown) => (e as AiError).code === "ai_content_too_large");
    await assert.rejects(splitBatchOnTooLarge([1, 2], async () => { throw http(503); }), (e: unknown) => (e as AiError).code === "ai_unavailable");
  });
});

describe("safeJson", () => {
  it("parses clean JSON unrepaired", () => {
    assert.deepEqual(safeJson('{"a":1}'), { ok: true, value: { a: 1 }, repaired: false });
  });
  it("strips code fences", () => {
    const r = safeJson('Here you go:\n```json\n{"a": [1,2]}\n```\nDone');
    assert.deepEqual(r, { ok: true, value: { a: [1, 2] }, repaired: true });
    assert.equal(safeJson('```json\n{"a":1}').ok, true);
  });
  it("removes trailing commas but not inside strings", () => {
    const r = safeJson('{"a":[1,2,],"b":"x,}",}');
    assert.deepEqual(r.ok && r.value, { a: [1, 2], b: "x,}" });
  });
  it("extracts first balanced object from prose, string-aware", () => {
    const r = safeJson('Sure! {"msg":"brace } inside","n":{"k":1}} hope that helps {ignored}');
    assert.deepEqual(r.ok && r.value, { msg: "brace } inside", n: { k: 1 } });
    assert.deepEqual(safeJson("result: [1,2,3] ok").ok && (safeJson("result: [1,2,3] ok") as { value: unknown }).value, [1, 2, 3]);
  });
  it("returns failures without throwing", () => {
    for (const bad of ["", "   ", "no json here", '{"a":', undefined, null, 5]) {
      const r = safeJson(bad);
      assert.equal(r.ok, false);
    }
  });
});

describe("estimateTokens", () => {
  it("chars/4 with default 10% margin and custom margin", () => {
    assert.equal(estimateTokens(""), 0);
    assert.equal(estimateTokens("a".repeat(400), { safetyMargin: 0 }), 100);
    assert.equal(estimateTokens("a".repeat(400)), 110);
    assert.equal(estimateTokens("a".repeat(400), { safetyMargin: 0.5 }), 150);
    assert.equal(estimateTokens("abc", { safetyMargin: 0 }), 1);
  });
});

describe("toApiErrorResponse", () => {
  it("rate limit -> 429 with Retry-After seconds", () => {
    const r = toApiErrorResponse(new RateLimitedAiError("secret", { retryAfterMs: 2500 }));
    assert.equal(r.status, 429);
    assert.equal(r.body.error, "ai_rate_limited");
    assert.equal(r.headers["Retry-After"], "3");
  });
  it("never leaks vendor text, stack or internals", () => {
    const r = toApiErrorResponse(http(500, { headers: { "x-secret": "k" } }));
    const s = JSON.stringify(r);
    assert.ok(!s.includes("secret-vendor-text"));
    assert.ok(!s.includes("stack"));
    assert.deepEqual(Object.keys(r.body).sort(), ["error", "message", "retryable"]);
    assert.equal(r.status, 503);
  });
  it("handles arbitrary thrown values, timeout, budget, validation", () => {
    assert.equal(toApiErrorResponse("boom").body.error, "ai_unknown");
    assert.equal(toApiErrorResponse(undefined).status, 502);
    assert.equal(toApiErrorResponse(new TimeoutAiError("t")).status, 504);
    assert.equal(toApiErrorResponse(new BudgetExhaustedAiError("b")).status, 429);
    assert.equal(toApiErrorResponse(new ValidationAiError("v")).status, 422);
    assert.equal(toApiErrorResponse(new TimeoutAiError("t")).headers["Retry-After"], undefined);
    assert.equal(toApiErrorResponse(new RetryableAiError("o", { code: "ai_circuit_open", retryAfterMs: 100 })).headers["Retry-After"], "1");
  });
});

describe("idempotencyKey", () => {
  it("is stable, order-insensitive for objects, and sensitive to parts", () => {
    const a = idempotencyKey("diag", "t1", { x: 1, y: [1, 2] });
    assert.equal(a, idempotencyKey("diag", "t1", { y: [1, 2], x: 1 }));
    assert.match(a, /^[0-9a-f]{32}$/);
    assert.notEqual(a, idempotencyKey("diag", "t2", { x: 1, y: [1, 2] }));
    assert.notEqual(idempotencyKey("a", "bc"), idempotencyKey("ab", "c"));
    assert.notEqual(idempotencyKey(1), idempotencyKey("1"));
    assert.notEqual(idempotencyKey(null), idempotencyKey("null"));
  });
});
