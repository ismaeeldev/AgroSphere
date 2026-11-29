// AI BYOK ledger capture at the provider boundary with FAKE provider clients (no network, no database, no real key).
// T-16 aborted stream, T-17 no usage, T-19 cost from fixtures, fault injection (401/429/insufficient_quota/500/timeout/truncated stream/malformed),
// canary key never in logs/errors, refusal is never masked by a missing fallback.
// Run: npx tsx tests/byok/llm.test.mts
import { describe, it, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.AI_KEY_MASTER_KEY_V1 = randomBytes(32).toString("base64");
process.env.AI_KEY_MASTER_VERSION = "1";
process.env.AI_BYOK_ENFORCED = "1";
const CANARY = "sk-" + "canary-FAKE-0000-DO-NOT-USE-9f3aXYZ1234567890";

const llm = await import("../../lib/ai/chat/llm");
const ctxMod = await import("../../lib/ai/byok/context");
const ledger = await import("../../lib/ai/byok/ledger");
const keys = await import("../../lib/ai/keys");
const { costMicro, priceFor } = await import("../../lib/ai/byok/prices");

const rows: ledger.LedgerRow[] = [];
ledger.__setLedgerSink({ insert: async (r) => void rows.push(r), spool: async () => undefined });
const captured: string[] = [];
for (const m of ["log", "info", "warn", "error"] as const) {
  const orig = console[m].bind(console);
  console[m] = (...a: unknown[]) => { captured.push(a.map((x) => (x instanceof Error ? `${x.name}: ${x.message}` : typeof x === "string" ? x : JSON.stringify(x))).join(" ")); orig(...(a as [])); };
}
const FAST = { sleep: async () => undefined, random: () => 0 } as never;

async function* chunks(parts: Array<Record<string, unknown>>, opts: { throwAfter?: number } = {}) {
  let i = 0;
  for (const p of parts) {
    if (opts.throwAfter !== undefined && i++ >= opts.throwAfter) throw Object.assign(new Error("stream reset"), { code: "ECONNRESET" });
    yield p;
  }
}
const oa = (create: (a: Record<string, unknown>) => unknown) => ({ chat: { completions: { create: async (a: Record<string, unknown>) => create(a) } }, embeddings: { create: async (a: Record<string, unknown>) => create(a) } });
const text = (s: string) => ({ choices: [{ delta: { content: s } }] });
const withUsage = (p: number, c: number, cached = 0) => ({ choices: [], usage: { prompt_tokens: p, completion_tokens: c, prompt_tokens_details: { cached_tokens: cached } } });
const drain = async (it: AsyncIterable<string>, stopAfter = Infinity) => { let n = 0; const out: string[] = []; for await (const d of it) { out.push(d); if (++n >= stopAfter) break; } return out; };
const inCtx = <R,>(fn: () => Promise<R>) => ctxMod.runWithAiContext({ tenantId: "biz" }, fn);
const flush = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => { rows.length = 0; });
after(() => { llm.__setLlmTestHooks(null); keys.__setResolverDeps(null); ledger.__setLedgerSink(null); });

describe("streaming usage capture", () => {
  it("usage chunk -> ok row, tokens as reported, cost = tokens x snapshot price (T-19)", async () => {
    llm.__setLlmTestHooks({ extra: FAST, openai: oa(() => chunks([text("Hel"), text("lo"), withUsage(1200, 80, 200)])) });
    await inCtx(async () => drain(await llm.openAiStreamer("sys", [{ role: "user", content: "hi" }])));
    await flush();
    assert.equal(rows.length, 1);
    const p = priceFor("openai", "gpt-4o-mini")!;
    assert.deepEqual([rows[0].status, rows[0].inputTokens, rows[0].outputTokens, rows[0].cachedTokens], ["ok", 1200, 80, 200]);
    assert.equal(rows[0].costMicro, costMicro(p, { inputTokens: 1200, outputTokens: 80, cachedTokens: 200 }));
    assert.equal(rows[0].priceInMicroPerM, 150000);
  });
  it("no usage chunk -> unmeasured, reservation kept, never zero (T-17)", async () => {
    llm.__setLlmTestHooks({ extra: FAST, openai: oa(() => chunks([text("a"), text("b")])) });
    await inCtx(async () => drain(await llm.openAiStreamer("sys", [{ role: "user", content: "hi" }])));
    await flush();
    assert.equal(rows[0].status, "unmeasured");
    assert.equal(rows[0].costMicro, null);
    assert.ok(rows[0].reservedMicro > 0);
  });
  it("client aborts mid-stream -> unmeasured with the reservation (T-16)", async () => {
    llm.__setLlmTestHooks({ extra: FAST, openai: oa(() => chunks([text("a"), text("b"), text("c"), withUsage(10, 10)])) });
    await inCtx(async () => drain(await llm.openAiStreamer("sys", [{ role: "user", content: "hi" }]), 1));
    await flush();
    assert.equal(rows.length, 1);
    assert.deepEqual([rows[0].status, rows[0].costMicro], ["unmeasured", null]);
    assert.ok(rows[0].reservedMicro > 0);
  });
  it("truncated stream (connection reset mid-answer) -> unmeasured, error surfaces, no double row", async () => {
    llm.__setLlmTestHooks({ extra: FAST, openai: oa(() => chunks([text("a"), text("b"), text("c")], { throwAfter: 2 })) });
    await assert.rejects(() => inCtx(async () => drain(await llm.openAiStreamer("sys", [{ role: "user", content: "hi" }]))));
    await flush();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, "unmeasured");
  });
  it("embedding call is recorded with provider-reported tokens", async () => {
    llm.__setLlmTestHooks({ extra: FAST, openai: oa(() => ({ data: [{ embedding: [0.1] }], usage: { prompt_tokens: 7, total_tokens: 7 } })) });
    await inCtx(() => llm.embedWithOpenAi("hello"));
    await flush();
    assert.deepEqual([rows[0].feature, rows[0].model, rows[0].inputTokens, rows[0].costMicro], ["embedding", "text-embedding-3-small", 7, 0]);
  });
  it("embedding with no usage field -> unmeasured", async () => {
    llm.__setLlmTestHooks({ extra: FAST, openai: oa(() => ({ data: [{ embedding: [0.1] }] })) });
    await inCtx(() => llm.embedWithOpenAi("hello"));
    await flush();
    assert.equal(rows[0].status, "unmeasured");
  });
  it("agent turn records tools usage", async () => {
    llm.__setLlmTestHooks({ extra: FAST, openai: oa(() => ({ choices: [{ message: { content: "ok", tool_calls: [] } }], usage: { prompt_tokens: 500, completion_tokens: 20 } })) });
    await inCtx(() => llm.openAiAgentLlm({ system: "s", messages: [{ role: "user", content: "q" }], tools: null, signal: new AbortController().signal, timeoutMs: 5000 }));
    await flush();
    assert.deepEqual([rows[0].feature, rows[0].status, rows[0].inputTokens, rows[0].outputTokens], ["tools", "ok", 500, 20]);
  });
  it("ledger rows never carry prompt or answer content", async () => {
    llm.__setLlmTestHooks({ extra: FAST, openai: oa(() => chunks([text("SECRET ANSWER"), withUsage(5, 5)])) });
    await inCtx(async () => drain(await llm.openAiStreamer("SECRET SYSTEM", [{ role: "user", content: "SECRET QUESTION" }])));
    await flush();
    assert.ok(!JSON.stringify(rows).includes("SECRET"));
  });
});

describe("fault injection: provider errors", () => {
  const err = (status: number, extra: Record<string, unknown> = {}) => Object.assign(new Error(`provider said ${status}: Incorrect API key provided: ${CANARY}`), { status, ...extra });
  for (const [name, e] of [["401", err(401)], ["429 rate limit", err(429)], ["insufficient_quota", err(429, { code: "insufficient_quota" })], ["500", err(500)], ["timeout", Object.assign(new Error("timed out"), { name: "APIConnectionTimeoutError" })]] as const) {
    it(`${name}: surfaces a classified error without the key or provider text, records nothing billed`, async () => {
      llm.__setLlmTestHooks({ extra: FAST, openai: oa(() => { throw e; }) });
      let caught: unknown;
      await inCtx(async () => llm.openAiStreamer("sys", [{ role: "user", content: "hi" }]).catch((x) => { caught = x; }));
      await flush();
      assert.ok(caught, "error expected");
      const shown = `${(caught as Error).message} ${(caught as { userMessage?: string }).userMessage ?? ""}`;
      assert.ok(!shown.includes(CANARY), "key leaked into the surfaced error: " + (caught as Error).name + " " + shown.slice(0, 160));
      assert.equal(rows.length, 0, "a failed open must not fabricate a billed row");
    });
  }
  it("no log line contains the canary", () => assert.ok(!captured.some((l) => l.includes(CANARY))));
});

describe("resolver refusal at the provider boundary (no injected client)", () => {
  const deps = (over: Record<string, unknown> = {}) => ({
    flagOn: () => true,
    tenant: async (id: string) => (id === "std" ? { plan: "standard", isDemo: false } : { plan: "business", isDemo: false }),
    tenantKey: async () => null,
    platformKey: () => undefined,
    settings: async () => ({ killSwitch: false, transitionAt: null }),
    now: () => new Date(),
    ...over,
  });
  it("a Standard tenant never reaches a provider (T-04)", async () => {
    keys.__setResolverDeps(deps() as never);
    llm.__setLlmTestHooks(null);
    await assert.rejects(() => ctxMod.runWithAiContext({ tenantId: "std" }, () => llm.openAiStreamer("s", [{ role: "user", content: "hi" }])), (e: { noKey?: boolean }) => e.noKey === true);
  });
  it("no context + flag on fails closed (never an env key)", async () => {
    keys.__setResolverDeps(deps() as never);
    await assert.rejects(() => llm.openAiStreamer("s", [{ role: "user", content: "hi" }]), (e: { noKey?: boolean }) => e.noKey === true);
  });
  it("a missing fallback key does not mask the primary failure", async () => {
    keys.__setResolverDeps(deps({ tenantKey: async (_t: string, p: string) => (p === "openai" ? { key: "OWN", status: "valid" } : null) }) as never);
    llm.__setLlmTestHooks({ extra: FAST, openai: oa(() => { throw Object.assign(new Error("boom"), { status: 500 }); }) });
    await assert.rejects(() => ctxMod.runWithAiContext({ tenantId: "biz" }, () => llm.openStreamWithFallback("s", [{ role: "user", content: "hi" }], llm.openAiStreamer, llm.anthropicStreamer)), (e: { code?: string }) => e.code !== "ai_misconfigured");
  });
});
