/* eslint-disable @typescript-eslint/no-explicit-any */
// AI BYOK core: price maths, key crypto, time windows, resolver, reservation. Pure (no DB, no network).
// Run: npx tsx tests/byok/core.test.mts
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.AI_KEY_MASTER_KEY_V1 = randomBytes(32).toString("base64");
process.env.AI_KEY_MASTER_KEY_V2 = randomBytes(32).toString("base64");
process.env.AI_KEY_MASTER_VERSION = "1";
const CANARY = "sk-" + "canary-FAKE-0000-DO-NOT-USE-9f3a";

const { costMicro, priceFor, priceTableStale, PRICE_TABLE_UPDATED } = await import("../../lib/ai/byok/prices");
const { encryptProviderKey, decryptProviderKey, last4Of } = await import("../../lib/ai/byok/key-crypto");
const { weekStartUtc, nextWeekResetUtc, tzDayKey, tzMonthKey } = await import("../../lib/ai/byok/windows");
const { resolveAiKey } = await import("../../lib/ai/keys");
const { createMemoryCounterStore, reserveAll, releaseAll } = await import("../../lib/ai/byok/reserve");

// deterministic PRNG so property failures print a reproducible seed
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

describe("cost maths", () => {
  it("fixture: gpt-4o-mini 1000 in / 500 out = 150 + 300 micro-USD", () => {
    const p = priceFor("openai", "gpt-4o-mini")!;
    assert.equal(costMicro(p, { inputTokens: 1000, outputTokens: 500, cachedTokens: 0 }), 450);
  });
  it("unknown model has no price (=> unmeasured)", () => assert.equal(priceFor("openai", "gpt-nonexistent"), null));
  it("rounding is half-up on integers; never float", () => {
    const p = { inMicroPerM: 150_000, outMicroPerM: 600_000, cachedInMicroPerM: 75_000 };
    assert.equal(costMicro(p, { inputTokens: 3, outputTokens: 0, cachedTokens: 0 }), 0);
    assert.equal(costMicro(p, { inputTokens: 4, outputTokens: 0, cachedTokens: 0 }), 1);
  });
  it("boundaries: zero, negative, NaN, huge are rejected or clamped, never NaN", () => {
    const p = priceFor("openai", "gpt-4o-mini")!;
    assert.equal(costMicro(p, { inputTokens: 0, outputTokens: 0, cachedTokens: 0 }), 0);
    assert.equal(costMicro(p, { inputTokens: -5, outputTokens: -5, cachedTokens: 0 }), 0);
    assert.equal(costMicro(p, { inputTokens: NaN, outputTokens: 1, cachedTokens: 0 }), null);
    assert.equal(costMicro(p, { inputTokens: Infinity, outputTokens: 1, cachedTokens: 0 }), null);
    assert.ok(Number.isSafeInteger(costMicro(p, { inputTokens: 1e9, outputTokens: 1e9, cachedTokens: 0 })!));
  });
  it("cached tokens never exceed input and are priced at the cached rate", () => {
    const p = priceFor("openai", "gpt-4o-mini")!;
    assert.equal(costMicro(p, { inputTokens: 1000, outputTokens: 0, cachedTokens: 1000 }), 75);
    assert.equal(costMicro(p, { inputTokens: 1000, outputTokens: 0, cachedTokens: 5000 }), 75);
  });
  it("property: cost equals independent BigInt computation; monotonic in tokens (seeded)", () => {
    const seed = 20261120;
    const r = rng(seed);
    const p = priceFor("openai", "gpt-4o-mini")!;
    for (let i = 0; i < 2000; i++) {
      const inp = Math.floor(r() * 2e6), out = Math.floor(r() * 2e5), c = Math.floor(r() * inp);
      const got = costMicro(p, { inputTokens: inp, outputTokens: out, cachedTokens: c })!;
      const num = BigInt(inp - c) * 150000n + BigInt(c) * 75000n + BigInt(out) * 600000n;
      const want = Number((num + 500000n) / 1000000n);
      assert.equal(got, want, `seed=${seed} i=${i}`);
      assert.ok(costMicro(p, { inputTokens: inp + 1, outputTokens: out, cachedTokens: c })! >= got, `monotonic seed=${seed}`);
    }
  });
  it("stale price table after 90 days", () => {
    assert.equal(priceTableStale(new Date(PRICE_TABLE_UPDATED + "T00:00:00Z")), false);
    assert.equal(priceTableStale(new Date(Date.parse(PRICE_TABLE_UPDATED + "T00:00:00Z") + 91 * 864e5)), true);
  });
});

describe("key crypto (AES-256-GCM, tenant-bound, versioned, fail closed)", () => {
  it("round trips and shows only last 4", () => {
    const e = encryptProviderKey("t1", "openai", CANARY);
    assert.equal(decryptProviderKey("t1", "openai", e.ciphertext), CANARY);
    assert.equal(last4Of(CANARY), CANARY.slice(-4));
    assert.ok(!e.ciphertext.includes(CANARY) && !e.ciphertext.includes(CANARY.slice(5, 20)));
  });
  it("ciphertext copied to another tenant or provider fails", () => {
    const e = encryptProviderKey("t1", "openai", CANARY);
    assert.throws(() => decryptProviderKey("t2", "openai", e.ciphertext));
    assert.throws(() => decryptProviderKey("t1", "anthropic", e.ciphertext));
  });
  it("tamper fails; two encryptions differ (random IV)", () => {
    const a = encryptProviderKey("t1", "openai", CANARY), b = encryptProviderKey("t1", "openai", CANARY);
    assert.notEqual(a.ciphertext, b.ciphertext);
    const parts = a.ciphertext.split(":");
    parts[3] = Buffer.from("xx").toString("base64");
    assert.throws(() => decryptProviderKey("t1", "openai", parts.join(":")));
  });
  it("old version still decrypts after rotation to v2", () => {
    const old = encryptProviderKey("t1", "openai", CANARY);
    process.env.AI_KEY_MASTER_VERSION = "2";
    try {
      const nw = encryptProviderKey("t1", "openai", CANARY);
      assert.ok(nw.ciphertext.startsWith("v2:"));
      assert.ok(old.ciphertext.startsWith("v1:"));
      assert.equal(decryptProviderKey("t1", "openai", old.ciphertext), CANARY);
    } finally {
      process.env.AI_KEY_MASTER_VERSION = "1";
    }
  });
  it("missing master key fails closed, error never contains the key", () => {
    const saved = process.env.AI_KEY_MASTER_KEY_V1;
    delete process.env.AI_KEY_MASTER_KEY_V1;
    try {
      assert.throws(() => encryptProviderKey("t1", "openai", CANARY), (e: Error) => !e.message.includes(CANARY));
    } finally {
      process.env.AI_KEY_MASTER_KEY_V1 = saved;
    }
  });
  it("wrong-length master key fails closed", () => {
    const saved = process.env.AI_KEY_MASTER_KEY_V1;
    process.env.AI_KEY_MASTER_KEY_V1 = Buffer.from("short").toString("base64");
    try {
      assert.throws(() => encryptProviderKey("t1", "openai", CANARY));
    } finally {
      process.env.AI_KEY_MASTER_KEY_V1 = saved;
    }
  });
});

describe("time windows", () => {
  it("week starts Monday 00:00 UTC; boundary exact", () => {
    assert.equal(weekStartUtc(new Date("2026-11-22T23:59:59.999Z")).toISOString(), "2026-11-16T00:00:00.000Z");
    assert.equal(weekStartUtc(new Date("2026-11-23T00:00:00.000Z")).toISOString(), "2026-11-23T00:00:00.000Z");
    assert.equal(nextWeekResetUtc(new Date("2026-11-22T23:59:59.999Z")).toISOString(), "2026-11-23T00:00:00.000Z");
  });
  it("tenant timezone day/month keys", () => {
    const t = new Date("2026-11-30T23:30:00Z");
    assert.equal(tzDayKey(t, "UTC"), "2026-11-30");
    assert.equal(tzDayKey(t, "Africa/Nairobi"), "2026-12-01");
    assert.equal(tzMonthKey(t, "Africa/Nairobi"), "2026-12");
    assert.equal(tzDayKey(t, "Not/AZone"), "2026-11-30");
  });
});

describe("resolver", () => {
  type Row = { plan: string; isDemo: boolean };
  const tenants: Record<string, Row> = {
    demo: { plan: "business", isDemo: true },
    biz: { plan: "business", isDemo: false },
    std: { plan: "standard", isDemo: false },
  };
  const base = (over: Record<string, unknown> = {}) =>
    ({
      flagOn: () => true,
      tenant: async (id: string) => tenants[id] ?? null,
      tenantKey: async () => null,
      platformKey: (p: string) => `PLATFORM-${p}`,
      settings: async () => ({ killSwitch: false, transitionAt: null as Date | null }),
      now: () => new Date("2026-11-20T00:00:00Z"),
      ...over,
    }) as never;
  const R = (tenantId: string, provider: "openai" | "anthropic" | "kindwise", d: never) => resolveAiKey({ tenantId, provider }, d) as Promise<any>;

  it("tenant key wins and is never the platform key", async () => {
    const r = await R("biz", "openai", base({ tenantKey: async () => ({ key: "OWN", status: "valid" }) }));
    assert.deepEqual([r.ok, r.source, r.key], [true, "tenant", "OWN"]);
  });
  it("own key invalid/out_of_credit refuses and NEVER falls back to platform/trial", async () => {
    for (const status of ["invalid", "out_of_credit"]) {
      const r = await R("biz", "openai", base({ tenantKey: async () => ({ key: "OWN", status }) }));
      assert.equal(r.ok, false);
      assert.equal(r.reason, status === "invalid" ? "key_invalid" : "out_of_credit");
    }
  });
  it("no key: trial with platform key when eligible", async () => {
    const r = await R("biz", "openai", base());
    assert.deepEqual([r.source, r.key], ["trial", "PLATFORM-openai"]);
  });
  it("kill switch refuses trial; demo unaffected", async () => {
    const d = base({ settings: async () => ({ killSwitch: true, transitionAt: null }) });
    assert.equal((await R("biz", "openai", d)).reason, "trial_disabled");
    assert.equal((await R("demo", "openai", d)).source, "demo");
  });
  it("transition window keeps legacy platform cap until the date", async () => {
    const d = base({ settings: async () => ({ killSwitch: false, transitionAt: new Date("2026-12-01T00:00:00Z") }) });
    assert.equal((await R("biz", "openai", d)).source, "platform_legacy");
  });
  it("demo uses platform key with no tenant key; startup/standard refused; unknown tenant refused", async () => {
    assert.equal((await R("demo", "openai", base())).source, "demo");
    assert.equal((await R("std", "openai", base())).reason, "plan_not_allowed");
    assert.equal((await R("zzz", "openai", base())).reason, "tenant_unknown");
  });
  it("trial never serves anthropic", async () => {
    assert.equal((await R("biz", "anthropic", base())).reason, "no_key");
  });
  it("missing platform key refuses (no undefined key passed on)", async () => {
    const d = base({ platformKey: () => undefined });
    assert.equal((await R("biz", "openai", d)).reason, "platform_key_missing");
    assert.equal((await R("demo", "openai", d)).reason, "platform_key_missing");
  });
  it("FLAG OFF: legacy platform key for everyone, no plan/trial rules; demo passes flag on and off with no key", async () => {
    const off = base({ flagOn: () => false });
    for (const id of ["biz", "std", "demo"]) assert.equal((await R(id, "openai", off)).source, id === "demo" ? "demo" : "platform_legacy");
    for (const flagOn of [true, false]) assert.equal((await R("demo", "openai", base({ flagOn: () => flagOn }))).ok, true);
  });
  it("mutation guard: tenant key lookup is attempted for the requested tenant only", async () => {
    const seen: string[] = [];
    await R("biz", "openai", base({ tenantKey: async (t: string) => { seen.push(t); return null; } }));
    assert.deepEqual(seen, ["biz"]);
  });
});

describe("reservation", () => {
  let store: ReturnType<typeof createMemoryCounterStore>;
  beforeEach(() => {
    store = createMemoryCounterStore();
  });
  it("50 parallel reservations near a cap admit exactly floor(cap/cost)", async () => {
    const res = await Promise.all(Array.from({ length: 50 }, () => reserveAll(store, [{ key: "k", amount: 7, cap: 100 }])));
    assert.equal(res.filter((r) => r.ok).length, 14);
    assert.equal(store.peek("k"), 98);
  });
  it("200 parallel reservations then reconcile never end above cap", async () => {
    const res = await Promise.all(Array.from({ length: 200 }, () => reserveAll(store, [{ key: "k", amount: 5, cap: 100 }])));
    const ok = res.filter((r) => r.ok);
    assert.equal(ok.length, 20);
    await Promise.all(ok.map((r) => releaseAll(store, (r as any).held.map((h: any) => ({ ...h, amount: 2 })))));
    assert.equal(store.peek("k"), 100 - 40);
  });
  it("multi-counter: failure on the second rolls the first back", async () => {
    await reserveAll(store, [{ key: "b", amount: 10, cap: 10 }]);
    const r = await reserveAll(store, [{ key: "a", amount: 3, cap: 10 }, { key: "b", amount: 1, cap: 10 }]);
    assert.equal(r.ok, false);
    assert.equal(store.peek("a"), 0);
  });
  it("negative / NaN / over-cap amounts are refused and never go negative", async () => {
    assert.equal((await reserveAll(store, [{ key: "k", amount: -1, cap: 10 }])).ok, false);
    assert.equal((await reserveAll(store, [{ key: "k", amount: NaN, cap: 10 }])).ok, false);
    assert.equal((await reserveAll(store, [{ key: "k", amount: 11, cap: 10 }])).ok, false);
    await releaseAll(store, [{ key: "k", amount: 99 }]);
    assert.equal(store.peek("k"), 0);
  });
  it("property: random reserve/release sequences keep 0 <= counter <= cap (seeded)", async () => {
    const seed = 424242;
    const r = rng(seed);
    for (let i = 0; i < 3000; i++) {
      if (r() < 0.6) await reserveAll(store, [{ key: "p", amount: Math.floor(r() * 30), cap: 500 }]);
      else await releaseAll(store, [{ key: "p", amount: Math.floor(r() * 40) }]);
      const v = store.peek("p");
      assert.ok(v >= 0 && v <= 500, `seed=${seed} i=${i} v=${v}`);
    }
  });
  it("Redis down: fail closed or open as instructed", async () => {
    const dead = { reserve: async () => { throw new Error("redis down"); }, release: async () => { throw new Error("redis down"); } };
    assert.equal((await reserveAll(dead as never, [{ key: "k", amount: 1, cap: 10 }], { onStoreError: "closed" })).ok, false);
    assert.equal((await reserveAll(dead as never, [{ key: "k", amount: 1, cap: 10 }], { onStoreError: "open" })).ok, true);
  });
});
