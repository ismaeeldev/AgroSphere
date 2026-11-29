// AI BYOK extras, pure (no DB, no network): T-14 error mapping, T-21 DST day windows, T-22 visitor/IP limits, Kindwise pool parsing and
// fail-closed reading, T-35 latency budget, R-35 cross-instance key revision (two simulated instances sharing one revision store),
// R-20 rounding, fixture-based differential cost check against REAL recorded provider responses.
// Run: npx tsx tests/byok/extra.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

process.env.AI_KEY_MASTER_KEY_V1 = randomBytes(32).toString("base64");
process.env.AI_KEY_MASTER_VERSION = "1";

const { classifyValidationError, VALIDATION_MESSAGES, looksLikeKey } = await import("../../lib/ai/byok/validate-key");
const { tzDayKey, secondsUntilTzDayEnds } = await import("../../lib/ai/byok/windows");
const { effectiveVisitorLimit, checkVisitorLimits, VISITOR_DEFAULTS } = await import("../../lib/ai/byok/visitor-limits");
const { createMemoryStore } = await import("../../lib/rate-limit/store");
const { parseUsageInfo, getKindwiseRemaining, clearKindwisePoolCache } = await import("../../lib/ai/byok/kindwise-pool");
const { createKeyCache, resolveAiKey } = await import("../../lib/ai/keys");
const { buildLedgerRow } = await import("../../lib/ai/byok/ledger");

describe("T-14: a key that cannot use the model is rejected with a specific reason", () => {
  it("maps provider failures to fixed reasons (404/model_not_found, 401, 402/insufficient_quota, 429, others)", () => {
    assert.equal(classifyValidationError({ status: 404 }), "model_unavailable");
    assert.equal(classifyValidationError({ status: 400, code: "model_not_found" }), "model_unavailable");
    assert.equal(classifyValidationError({ status: 401 }), "invalid_key");
    assert.equal(classifyValidationError({ status: 403 }), "invalid_key");
    assert.equal(classifyValidationError({ status: 429, code: "insufficient_quota" }), "no_credit");
    assert.equal(classifyValidationError({ status: 402 }), "no_credit");
    assert.equal(classifyValidationError({ status: 429 }), "rate_limited");
    assert.equal(classifyValidationError({ status: 500 }), "unreachable");
    assert.equal(classifyValidationError(new Error("boom")), "unreachable");
    assert.equal(classifyValidationError(null), "unreachable");
  });
  it("messages are fixed strings that never echo provider text", () => {
    for (const m of Object.values(VALIDATION_MESSAGES)) assert.ok(m.length > 20 && !/sk-/.test(m));
  });
  it("key shape check: control characters, spaces, wrong prefix, huge are malformed", () => {
    assert.equal(looksLikeKey("openai", "sk-" + "a".repeat(40)), true);
    for (const bad of ["", " ", "sk-" + "a".repeat(40) + "\n", "sk- a" + "a".repeat(40), "pk-" + "a".repeat(40), "sk-" + "a".repeat(400), "sk-short"]) assert.equal(looksLikeKey("openai", bad), false, JSON.stringify(bad).slice(0, 30));
    assert.equal(looksLikeKey("anthropic", "sk-ant-" + "a".repeat(40)), true);
    assert.equal(looksLikeKey("anthropic", "sk-" + "a".repeat(40)), false);
  });
});

describe("T-21: tenant-timezone day windows across DST", () => {
  it("fall-back day in New York is 25 hours long; spring-forward day is 23 hours", () => {
    assert.equal(secondsUntilTzDayEnds(new Date("2026-11-01T04:00:00Z"), "America/New_York"), 25 * 3600); // local midnight, EDT -> EST that night
    assert.equal(secondsUntilTzDayEnds(new Date("2026-03-08T05:00:00Z"), "America/New_York"), 23 * 3600); // local midnight, EST -> EDT that day
    assert.equal(secondsUntilTzDayEnds(new Date("2026-06-10T04:00:00Z"), "America/New_York"), 24 * 3600);
  });
  it("the day key is stable inside the long day and flips exactly at local midnight", () => {
    const tz = "America/New_York";
    assert.equal(tzDayKey(new Date("2026-11-01T04:00:00Z"), tz), "2026-11-01");
    assert.equal(tzDayKey(new Date("2026-11-02T04:59:59Z"), tz), "2026-11-01"); // still Nov 1 (EST, 25 h day)
    assert.equal(tzDayKey(new Date("2026-11-02T05:00:00Z"), tz), "2026-11-02");
  });
  it("a zone without DST and an invalid zone behave", () => {
    assert.equal(secondsUntilTzDayEnds(new Date("2026-11-01T21:00:00Z"), "Africa/Nairobi"), 24 * 3600); // 00:00 EAT
    assert.equal(secondsUntilTzDayEnds(new Date("2026-11-01T00:00:00Z"), "Not/AZone"), 24 * 3600);
  });
});

describe("T-22: per-visitor and per-IP limits, stricter for guests, owner can only tighten", () => {
  it("effective limit: default per kind; the owner's value only lowers it; junk is ignored", () => {
    assert.equal(effectiveVisitorLimit("guest", null), 20);
    assert.equal(effectiveVisitorLimit("customer", null), 60);
    assert.equal(effectiveVisitorLimit("guest", 5), 5);
    assert.equal(effectiveVisitorLimit("guest", 500), 20, "the owner cannot loosen");
    for (const junk of [0, -3, 1.5, NaN]) assert.equal(effectiveVisitorLimit("guest", junk as number), 20);
    assert.ok(VISITOR_DEFAULTS.guest.perVisitorPerHour < VISITOR_DEFAULTS.customer.perVisitorPerHour);
    assert.ok(VISITOR_DEFAULTS.guest.perIpPerHour < VISITOR_DEFAULTS.customer.perIpPerHour);
  });
  it("a guest is stopped at its 21st question, a customer is not", async () => {
    const store = createMemoryStore();
    let g = 0;
    for (let i = 0; i < 25; i++) if ((await checkVisitorLimits({ tenantId: "t", kind: "guest", visitorId: "g1", ip: "1.1.1.1", ownerPerHour: null, store })).allowed) g++;
    assert.equal(g, 20);
    let c = 0;
    for (let i = 0; i < 25; i++) if ((await checkVisitorLimits({ tenantId: "t", kind: "customer", visitorId: "c1", ip: "2.2.2.2", ownerPerHour: null, store })).allowed) c++;
    assert.equal(c, 25);
  });
  it("the owner's tighter setting applies (5 per hour)", async () => {
    const store = createMemoryStore();
    let n = 0;
    for (let i = 0; i < 10; i++) if ((await checkVisitorLimits({ tenantId: "t", kind: "guest", visitorId: "g2", ip: "3.3.3.3", ownerPerHour: 5, store })).allowed) n++;
    assert.equal(n, 5);
  });
  it("one IP rotating many guest ids is stopped by the per-IP limit (40/hour)", async () => {
    const store = createMemoryStore();
    let ok = 0;
    let by = "";
    for (let i = 0; i < 60; i++) {
      const r = await checkVisitorLimits({ tenantId: "t", kind: "guest", visitorId: `rot${i}`, ip: "9.9.9.9", ownerPerHour: null, store });
      if (r.allowed) ok++;
      else by = r.by ?? "";
    }
    assert.equal(ok, 40);
    assert.equal(by, "ip");
  });
  it("tenants do not share counters; 100 parallel guest questions admit exactly 20", async () => {
    const store = createMemoryStore();
    const res = await Promise.all(Array.from({ length: 100 }, () => checkVisitorLimits({ tenantId: "ta", kind: "guest", visitorId: "same", ip: "5.5.5.5", ownerPerHour: null, store })));
    assert.equal(res.filter((r) => r.allowed).length, 20);
    assert.equal((await checkVisitorLimits({ tenantId: "tb", kind: "guest", visitorId: "same", ip: "5.5.5.5", ownerPerHour: null, store })).allowed, true);
  });
});

describe("Kindwise real-credit reading (endpoint verified live 2026-11-21) and fail-closed behaviour", () => {
  const live = { active: true, credit_limits: { day: null, week: null, month: null, total: 50 }, used: { day: 0, week: 23, month: 23, total: 23 }, can_use_credits: { value: true, reason: null }, remaining: { day: null, week: null, month: null, total: 27 } };
  it("parses the verified response shape", () => assert.deepEqual(parseUsageInfo(live), { remaining: 27 }));
  it("can_use_credits=false means 0; the tightest window wins; garbage is null (unverifiable)", () => {
    assert.deepEqual(parseUsageInfo({ ...live, can_use_credits: { value: false } }), { remaining: 0 });
    assert.deepEqual(parseUsageInfo({ remaining: { total: 40, day: 3 } }), { remaining: 3 });
    for (const bad of [null, undefined, 5, "x", {}, { remaining: {} }, { remaining: { total: "27" } }, { remaining: { total: -1 } }, { remaining: { total: NaN } }]) assert.equal(parseUsageInfo(bad), null, JSON.stringify(bad));
  });
  it("network error, non-200 and bad JSON all return null; success is cached for 60 s", async () => {
    clearKindwisePoolCache();
    assert.equal(await getKindwiseRemaining("k", (async () => { throw new Error("net"); }) as never, 0), null);
    assert.equal(await getKindwiseRemaining("k", (async () => ({ ok: false, status: 500, json: async () => ({}) })) as never, 0), null);
    assert.equal(await getKindwiseRemaining("k", (async () => ({ ok: true, status: 200, json: async () => { throw new Error("bad json"); } })) as never, 0), null);
    let calls = 0;
    const f = (async () => { calls++; return { ok: true, status: 200, json: async () => live }; }) as never;
    assert.deepEqual(await getKindwiseRemaining("k", f, 1_000), { remaining: 27 });
    assert.deepEqual(await getKindwiseRemaining("k", f, 30_000), { remaining: 27 });
    assert.equal(calls, 1);
    await getKindwiseRemaining("k", f, 70_000);
    assert.equal(calls, 2);
    clearKindwisePoolCache();
  });
});

describe("R-35: two instances sharing the Redis revision number", () => {
  function world() {
    let rev = 0;
    let revUp = true;
    const db = new Map<string, { key: string; status: string }>([["t1:openai", { key: "KEY-A", status: "valid" }]]);
    let t = 0;
    const mk = () => createKeyCache({ now: () => t, ttlMs: 60_000, revision: async () => (revUp ? rev : null), load: async (tn, p) => db.get(`${tn}:${p}`) ?? null });
    return { a: mk(), b: mk(), db, bump: () => void rev++, setT: (n: number) => void (t = n), redisDown: (d: boolean) => void (revUp = !d) };
  }
  it("rotation on instance A is seen by instance B on its very next call (no 60 s wait)", async () => {
    const w = world();
    assert.equal((await w.b.get("t1", "openai"))?.key, "KEY-A");
    w.db.set("t1:openai", { key: "KEY-B", status: "valid" });
    w.bump(); // what bumpKeyRevision does on instance A
    w.a.drop("t1", "openai");
    assert.equal((await w.a.get("t1", "openai"))?.key, "KEY-B");
    assert.equal((await w.b.get("t1", "openai"))?.key, "KEY-B", "instance B served a stale rotated-out key");
  });
  it("removal on A stops new calls on B immediately", async () => {
    const w = world();
    await w.b.get("t1", "openai");
    w.db.delete("t1:openai");
    w.bump();
    assert.equal(await w.b.get("t1", "openai"), null);
  });
  it("Redis down: the cached key is served only until the 60 s TTL, then it is re-read from the database", async () => {
    const w = world();
    await w.b.get("t1", "openai");
    w.redisDown(true);
    w.db.set("t1:openai", { key: "KEY-B", status: "valid" });
    w.setT(30_000);
    assert.equal((await w.b.get("t1", "openai"))?.key, "KEY-A", "within the TTL the old key may still be served (documented worst case)");
    w.setT(60_001);
    assert.equal((await w.b.get("t1", "openai"))?.key, "KEY-B", "after the TTL the new key must be used");
  });
  it("a rotation landing BETWEEN the revision read and the row read cannot pin an old key to the new revision (B-8)", async () => {
    let rev = 0;
    const db = new Map([["t1:openai", { key: "KEY-A", status: "valid" }]]);
    const c = createKeyCache({
      now: () => 0, ttlMs: 60_000,
      revision: async () => rev,
      load: async (t, p) => { const r = db.get(`${t}:${p}`)!; db.set("t1:openai", { key: "KEY-B", status: "valid" }); rev++; return r; }, // rotation happens mid-load
    });
    assert.equal((await c.get("t1", "openai"))?.key, "KEY-A");
    assert.equal((await c.get("t1", "openai"))?.key, "KEY-B", "the stale entry must be dropped on the next call");
  });
  it("an undecryptable row yields an invalid status with an empty key (never throws, never logs the ciphertext)", async () => {
    const c = createKeyCache({ now: () => 0, ttlMs: 1, revision: async () => 0, load: async () => { throw new Error("bad tag"); } });
    assert.deepEqual(await c.get("t1", "openai"), { key: "", status: "invalid" });
  });
});

describe("T-35: latency budget of the chat-path additions", () => {
  const deps = (): never => ({
    flagOn: () => true,
    tenant: async () => ({ plan: "business", isDemo: false }),
    tenantKey: async () => ({ key: "OWN", status: "valid" }),
    platformKey: () => "P",
    settings: async () => ({ killSwitch: false, transitionAt: null }),
    now: () => new Date(),
  }) as never;
  it("a warm key resolve costs well under 5 ms (p95); the gate latency is measured in db.test.mts", async () => {
    const lat: number[] = [];
    for (let i = 0; i < 500; i++) {
      const t0 = performance.now();
      await resolveAiKey({ tenantId: "t1", provider: "openai" }, deps());
      lat.push(performance.now() - t0);
    }
    lat.sort((a, b) => a - b);
    assert.ok(lat[Math.floor(lat.length * 0.95)] < 5, `p95 ${lat[Math.floor(lat.length * 0.95)].toFixed(3)} ms`);
  });
});

describe("differential cost check against REAL recorded provider responses (T-19)", () => {
  const dir = path.resolve(import.meta.dirname, "fixtures");
  const load = (n: string) => JSON.parse(readFileSync(path.join(dir, n), "utf8")) as { provider: string; model: string; capturedAt: string; usage: { prompt_tokens: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } };
  // Independent recomputation: prices typed here as USD-per-million DECIMAL STRINGS from the official pages (not imported from prices.ts), BigInt only.
  const USD_PER_M: Record<string, { i: string; o: string; c: string }> = { "gpt-4o-mini": { i: "0.15", o: "0.60", c: "0.075" }, "text-embedding-3-small": { i: "0.02", o: "0", c: "0.02" } };
  const micro = (usd: string) => BigInt(Math.round(Number(usd) * 1_000_000)); // micro-USD per million tokens
  function independent(model: string, u: { inp: number; out: number; cached: number }): number {
    const p = USD_PER_M[model];
    const num = BigInt(u.inp - u.cached) * micro(p.i) + BigInt(u.cached) * micro(p.c) + BigInt(u.out) * micro(p.o);
    return Number((num + 500000n) / 1000000n);
  }
  for (const [file, feature] of [["real-chat.json", "chat"], ["real-embedding.json", "embedding"]] as const) {
    it(`${file}: the ledger row equals the independent calculation to the micro-USD`, () => {
      const f = load(file);
      assert.ok(f.usage.prompt_tokens > 0, "fixture must hold real provider-reported tokens");
      assert.ok(!JSON.stringify(f).match(/sk-[A-Za-z0-9]{8,}/), "fixture must not contain a key");
      const usage = { inputTokens: f.usage.prompt_tokens, outputTokens: f.usage.completion_tokens ?? 0, cachedTokens: f.usage.prompt_tokens_details?.cached_tokens ?? 0 };
      const row = buildLedgerRow({ tenantId: "t", feature, provider: f.provider, model: f.model, keySource: "tenant", usage });
      assert.equal(row.status, "ok");
      assert.equal(row.costMicro, independent(f.model, { inp: usage.inputTokens, out: usage.outputTokens, cached: usage.cachedTokens }));
    });
  }
});
