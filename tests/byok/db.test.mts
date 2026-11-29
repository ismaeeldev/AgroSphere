// AI BYOK against real Neon with THROWAWAY tenants (purged). No provider is ever called: validation is injected, keys are fake.
// Covers: key save/replace/remove + canary leak scan (T-07,T-09,T-11,T-13), roles/impersonation/plan on the real routes (T-04,T-12),
// RLS isolation (T-32), ledger maths and summary (T-19), warning dedupe under concurrency (T-28), trial diagnosis pool (T-24),
// gate: trial week/ceiling/kill switch/Redis-down/failed-message release, own-key limits + DB fallback, demo untouched (T-05,T-20,T-23,T-26,T-27,T-34),
// tenant hard delete purge (T-37).
// Run: npx tsx --env-file=.env.local tests/byok/db.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { actAs, isolated, call, installSessionStub, createTenant, purgeTenant } from "../helpers/r12i.mts";

process.env.AI_KEY_MASTER_KEY_V1 = randomBytes(32).toString("base64");
process.env.AI_KEY_MASTER_VERSION = "1";
process.env.AI_BYOK_ENFORCED = "1";
process.env.OPENAI_API_KEY = "sk-PLATFORM-FAKE-openai-0000000000";
process.env.KINDWISE_API_KEY = "PLATFORMFAKEKINDWISE0000";
delete process.env.ANTHROPIC_API_KEY;
const CANARY = "sk-" + "canary-FAKE-0000-DO-NOT-USE-9f3aXYZ1234567890";

installSessionStub();
const { prisma } = await import("../../lib/prisma");
const { withTenantContext, withPlatformContext } = await import("../../lib/auth-db");
const keysMod = await import("../../lib/ai/keys");
const ctxMod = await import("../../lib/ai/byok/context");
const svc = await import("../../lib/ai/byok/key-service");
const ledger = await import("../../lib/ai/byok/ledger");
const gate = await import("../../lib/ai/byok/gate");
const warn = await import("../../lib/ai/byok/warnings");
const diag = await import("../../lib/ai/byok/diagnosis-gate");
const reserve = await import("../../lib/ai/byok/reserve");
const settingsMod = await import("../../lib/ai/byok/tenant-settings");
const trialMod = await import("../../lib/ai/byok/trial-settings");
const keysRoute = await import("../../app/api/dashboard/ai/keys/route");
const usageRoute = await import("../../app/api/dashboard/ai/usage/route");

// capture everything printed so the canary scan covers logs
const captured: string[] = [];
for (const m of ["log", "info", "warn", "error"] as const) {
  const orig = console[m].bind(console);
  console[m] = (...a: unknown[]) => { captured.push(a.map((x) => (x instanceof Error ? x.stack ?? x.message : typeof x === "string" ? x : JSON.stringify(x))).join(" ")); orig(...(a as [])); };
}

const stamp = Date.now().toString(36);
let T = "", T2 = "", S = "";
const sub = (n: string) => `byok${n}${stamp}`;
const actor = { id: "byok-test-actor", nameSnapshot: "Test Owner" };
const okValidate = async () => ({ ok: true as const });
const origin = (s: string) => `http://${s}.localhost:3000`;
const asRole = (tenantId: string, subdomain: string, roles: string[], extra: Record<string, unknown> = {}, o: { method?: string; body?: unknown; imp?: boolean } = {}, mod: unknown = keysRoute) =>
  isolated(async () => { actAs({ id: `u-${roles[0]}`, tenantId, roles, isImpersonation: o.imp } as never); return call(mod, { method: o.method ?? "GET", tenantId, subdomain, origin: origin(subdomain), body: o.body, ...extra }); });
const inCtx = <R,>(tenantId: string, fn: () => Promise<R>) => ctxMod.runWithAiContext({ tenantId }, fn);

before(async () => {
  warn.__setWarningNotifier({ send: async () => undefined }); // never send real mail from tests
  T = await createTenant(sub("a"), "business", "byok A");
  T2 = await createTenant(sub("b"), "business", "byok B");
  S = await createTenant(sub("s"), "startup", "byok startup");
});
after(async () => {
  const race = <R,>(p: Promise<R>, ms: number) => Promise.race([p, new Promise<R>((r) => setTimeout(() => r(undefined as R), ms))]);
  for (const t of [T, T2, S]) {
    if (!t) continue;
    const exists = await race(prisma.tenant.findUnique({ where: { id: t }, select: { id: true } }).catch(() => null), 20_000);
    if (exists) await race(purgeTenant(t).catch(() => 0), 120_000);
  }
  await race(prisma.$disconnect(), 10_000);
  setTimeout(() => process.exit(process.exitCode ?? 0), 90000); // the pooled Neon sockets can outlive the suite; end the process ourselves
});

describe("keys: save, replace, remove, resolver, canary", () => {
  it("bad key shape is rejected before any network call and nothing is stored (T-07)", async () => {
    const r = await asRole(T, sub("a"), ["tenant_owner"], {}, { method: "PUT", body: { provider: "openai", key: "not-a-key" } });
    assert.equal(r.status, 422, JSON.stringify(r.json));
    assert.equal(r.json.reason, "malformed");
    assert.equal((await withTenantContext(T, (tx) => tx.tenantAiKey.count({ where: { tenantId: T } }))), 0);
  });
  it("rejected validation stores nothing and audits the failure without the key", async () => {
    const r = await svc.saveProviderKey({ tenantId: T, actor, provider: "openai", key: CANARY }, async () => ({ ok: false, reason: "invalid_key", message: "x" }));
    assert.equal(r.ok, false);
    assert.equal(await withTenantContext(T, (tx) => tx.tenantAiKey.count({ where: { tenantId: T } })), 0);
  });
  it("saves encrypted, shows only last4, audits; canary appears in no column or log (T-08 service part, T-09)", async () => {
    const r = await svc.saveProviderKey({ tenantId: T, actor, provider: "openai", key: CANARY }, okValidate);
    assert.equal(r.ok, true);
    const statuses = await svc.listKeyStatuses(T);
    assert.equal(statuses.find((s) => s.provider === "openai")?.last4, CANARY.slice(-4));
    const row = await withTenantContext(T, (tx) => tx.tenantAiKey.findFirstOrThrow({ where: { tenantId: T } }));
    assert.ok(row.ciphertext.startsWith("v1:") && !row.ciphertext.includes(CANARY));
    // scan every column of every row the tenant owns, except the ciphertext itself
    const dump = await withTenantContext(T, async (tx) => {
      const out: string[] = [];
      for (const tbl of ["TenantAiKey", "TenantAiSettings", "AiUsageEvent", "AiWarningState", "AuditLog"]) {
        const rows = await tx.$queryRawUnsafe<{ j: string }[]>(`SELECT row_to_json(t)::text AS j FROM "${tbl}" t WHERE "tenantId" = $1`, T);
        for (const x of rows) out.push(tbl === "TenantAiKey" ? x.j.replace(row.ciphertext, "<ct>") : x.j);
      }
      return out.join("\n");
    });
    assert.ok(!dump.includes(CANARY) && !dump.includes(CANARY.slice(3, 30)), "canary leaked into a database column");
    const g = await asRole(T, sub("a"), ["tenant_owner"]);
    assert.ok(!JSON.stringify(g.json).includes(CANARY.slice(3, 30)), "canary in GET response");
  });
  it("resolver returns the tenant's own key (T-01) and a replacement is visible immediately across the cache (T-13)", async () => {
    keysMod.clearKeyCache();
    const a = await keysMod.resolveAiKey({ tenantId: T, provider: "openai" });
    assert.equal(a.ok && a.source, "tenant");
    assert.equal(a.ok && a.key, CANARY);
    const NEW = "sk-" + "canary-FAKE-1111-REPLACEMENT-000000000000";
    await svc.saveProviderKey({ tenantId: T, actor, provider: "openai", key: NEW }, okValidate);
    const b = await keysMod.resolveAiKey({ tenantId: T, provider: "openai" });
    assert.equal(b.ok && b.key, NEW, "cached old key survived a rotation");
    const rows = await withTenantContext(T, (tx) => tx.tenantAiKey.findMany({ where: { tenantId: T } }));
    assert.equal(rows.length, 1, "replacement must not leave a second ciphertext");
  });
  it("ciphertext copied to another tenant cannot be used (T-11)", async () => {
    const row = await withTenantContext(T, (tx) => tx.tenantAiKey.findFirstOrThrow({ where: { tenantId: T } }));
    await withTenantContext(T2, (tx) => tx.tenantAiKey.create({ data: { tenantId: T2, provider: "openai", ciphertext: row.ciphertext, keyVersion: 1, last4: "xxxx" } }));
    keysMod.clearKeyCache();
    const r = await keysMod.resolveAiKey({ tenantId: T2, provider: "openai" });
    assert.equal(r.ok, false, "a copied ciphertext must not decrypt for another tenant");
    await withTenantContext(T2, (tx) => tx.tenantAiKey.deleteMany({ where: { tenantId: T2 } }));
  });
  it("invalid status refuses and never falls back to trial/platform (T-03); out of credit warns once", async () => {
    keysMod.clearKeyCache();
    assert.equal(await svc.markKeyStatus(T, "openai", "invalid"), true);
    assert.equal(await svc.markKeyStatus(T, "openai", "invalid"), false, "same state twice must not re-warn");
    const r = await keysMod.resolveAiKey({ tenantId: T, provider: "openai" });
    assert.deepEqual([r.ok, !r.ok && r.reason], [false, "key_invalid"]);
    await svc.markKeyStatus(T, "openai", "out_of_credit");
    const r2 = await keysMod.resolveAiKey({ tenantId: T, provider: "openai" });
    assert.equal(!r2.ok && r2.reason, "out_of_credit");
  });
  it("removal stops new calls immediately and the tenant falls to the trial (not the platform cap) (T-13)", async () => {
    assert.equal(await svc.removeProviderKey({ tenantId: T, actor, provider: "openai" }), true);
    const r = await keysMod.resolveAiKey({ tenantId: T, provider: "openai" });
    assert.equal(r.ok && r.source, "trial");
    assert.equal(await svc.removeProviderKey({ tenantId: T, actor, provider: "openai" }), false);
    assert.equal(await withTenantContext(T, (tx) => tx.tenantAiKey.count({ where: { tenantId: T } })), 0);
  });
  it("no log line contains the canary or the replacement key", () => {
    assert.ok(!captured.some((l) => l.includes(CANARY) || l.includes("REPLACEMENT-000")), "key material reached the logs");
  });
});

describe("routes: roles, plan, impersonation (T-04, T-12)", () => {
  it("owner and admin read; finance and other roles refused (API consistent with the page)", async () => {
    for (const roles of [["tenant_owner"], ["tenant_admin"]]) assert.equal((await asRole(T, sub("a"), roles)).status, 200, roles.join());
    for (const roles of [["finance_manager"], ["order_manager"]]) assert.equal((await asRole(T, sub("a"), roles)).status, 403, roles.join());
  });
  it("writes are owner only: admin and finance get 403", async () => {
    for (const roles of [["tenant_admin"], ["finance_manager"]]) {
      assert.equal((await asRole(T, sub("a"), roles, {}, { method: "PUT", body: { provider: "openai", key: CANARY } })).status, 403, roles.join());
      assert.equal((await asRole(T, sub("a"), roles, {}, { method: "DELETE", body: { provider: "openai" } })).status, 403);
      assert.equal((await asRole(T, sub("a"), roles, {}, { method: "PUT", body: { dailyMessages: 5 } }, usageRoute)).status, 403);
    }
  });
  it("impersonation is rejected for GET and writes on both routes", async () => {
    for (const method of ["GET", "PUT", "DELETE"]) {
      const r = await asRole(T, sub("a"), ["tenant_owner"], {}, { method, body: { provider: "openai", key: CANARY }, imp: true });
      assert.ok([403].includes(r.status), `${method} ${r.status}`);
    }
    const u = await asRole(T, sub("a"), ["tenant_owner"], {}, { imp: true }, usageRoute);
    assert.equal(u.status, 403);
  });
  it("Startup tenant is refused (plan gate)", async () => {
    const r = await asRole(S, sub("s"), ["tenant_owner"]);
    assert.ok(r.status === 403 || r.status === 402, String(r.status));
  });
  it("settings: ranges validated, saved, audited; fallback needs the acknowledgement", async () => {
    const bad = await asRole(T, sub("a"), ["tenant_owner"], {}, { method: "PUT", body: { dailyMessages: -1 } }, usageRoute);
    assert.equal(bad.status, 400, JSON.stringify(bad.json));
    const noAck = await asRole(T, sub("a"), ["tenant_owner"], {}, { method: "PUT", body: { fallbackEnabled: true } }, usageRoute);
    assert.equal(noAck.status, 400, JSON.stringify(noAck.json));
    const ok = await asRole(T, sub("a"), ["tenant_owner"], {}, { method: "PUT", body: { chatModel: "gpt-4.1-mini", dailyMessages: 5, dailySpendUsd: 1.5 } }, usageRoute);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const s = await withTenantContext(T, (tx) => tx.tenantAiSettings.findUniqueOrThrow({ where: { tenantId: T } }));
    assert.equal(s.chatModel, "gpt-4.1-mini");
    assert.equal(Number(s.dailySpendMicro), 1_500_000);
    const audits = await withTenantContext(T, (tx) => tx.auditLog.findMany({ where: { tenantId: T, action: { in: ["ai_model_changed", "ai_limits_changed"] } }, select: { action: true } }));
    assert.deepEqual(audits.map((a) => a.action).sort(), ["ai_limits_changed", "ai_model_changed"]);
    const notAllowed = await asRole(T, sub("a"), ["tenant_owner"], {}, { method: "PUT", body: { chatModel: "gpt-9-ultra" } }, usageRoute);
    assert.equal(notAllowed.status, 400);
    settingsMod.invalidateTenantAiSettings(T);
  });
});

describe("RLS isolation (T-32)", () => {
  it("another tenant sees nothing; platform context sees ledger rows but never keys", async () => {
    await svc.saveProviderKey({ tenantId: T, actor, provider: "openai", key: CANARY }, okValidate);
    await ledger.recordUsage({ tenantId: T, feature: "chat", provider: "openai", model: "gpt-4o-mini", keySource: "tenant", usage: { inputTokens: 10, outputTokens: 5, cachedTokens: 0 } });
    for (const model of ["tenantAiKey", "aiUsageEvent", "tenantAiSettings"] as const) {
      const rows = await withTenantContext(T2, (tx) => (tx[model] as unknown as { findMany(a: unknown): Promise<unknown[]> }).findMany({}));
      assert.equal(rows.length, 0, `${model} leaked across tenants`);
    }
    const plat = await withPlatformContext(async (tx) => ({ ev: await tx.aiUsageEvent.count({ where: { tenantId: T } }), keys: await tx.tenantAiKey.count({ where: { tenantId: T } }) }));
    assert.ok(plat.ev >= 1);
    assert.equal(plat.keys, 0, "platform context must not read key rows");
    // a write for another tenant under this tenant context is refused by WITH CHECK
    await assert.rejects(() => withTenantContext(T2, (tx) => tx.aiUsageEvent.create({ data: { tenantId: T, feature: "chat", provider: "openai", model: "m", keySource: "tenant", status: "ok" } })));
    await svc.removeProviderKey({ tenantId: T, actor, provider: "openai" });
  });
});

describe("ledger (T-19, T-16, T-17, T-18)", () => {
  it("recorded cost equals tokens x snapshot price; unknown model and missing usage are unmeasured, never zero", async () => {
    await withTenantContext(T, (tx) => tx.aiUsageEvent.deleteMany({ where: { tenantId: T } }));
    await ledger.recordUsage({ tenantId: T, feature: "chat", provider: "openai", model: "gpt-4o-mini", keySource: "tenant", usage: { inputTokens: 1000, outputTokens: 500, cachedTokens: 0 } });
    await ledger.recordUsage({ tenantId: T, feature: "chat", provider: "openai", model: "gpt-unknown", keySource: "tenant", usage: { inputTokens: 10, outputTokens: 10, cachedTokens: 0 } });
    await ledger.recordUsage({ tenantId: T, feature: "chat", provider: "openai", model: "gpt-4o-mini", keySource: "tenant", usage: null, failed: false, reservedMicro: 1500 });
    await ledger.recordUsage({ tenantId: T, feature: "embedding", provider: "openai", model: "text-embedding-3-small", keySource: "tenant", usage: { inputTokens: 100000, outputTokens: 0, cachedTokens: 0 } });
    const rows = await withTenantContext(T, (tx) => tx.aiUsageEvent.findMany({ where: { tenantId: T }, orderBy: { createdAt: "asc" } }));
    assert.deepEqual(rows.map((r) => [r.status, r.costMicro]), [["ok", 450], ["unmeasured", null], ["unmeasured", null], ["ok", 2000]]);
    assert.equal(rows[0].priceInMicroPerM, 150000); // snapshot stored on the row
    const sum = await ledger.getUsageSummary(T, "UTC");
    assert.equal(sum.today.costMicro, 2450);
    assert.equal(sum.today.unmeasuredCalls, 2);
    assert.equal(sum.today.calls, 4);
  });
  it("unmeasured rows are closed by the reconcile job and keep their reservation", async () => {
    const n = await ledger.reconcileUnmeasured(0, new Date(Date.now() + 1000));
    assert.ok(n >= 2);
    const r = await withTenantContext(T, (tx) => tx.aiUsageEvent.findMany({ where: { tenantId: T, status: "unmeasured" } }));
    assert.ok(r.every((x) => x.reconciledAt && x.reservedMicro >= 0));
  });
  it("a ledger insert failure spools instead of losing the call, never throws", async () => {
    const spooled: unknown[] = [];
    const where = await ledger.recordUsage({ tenantId: T, feature: "chat", provider: "openai", model: "gpt-4o-mini", keySource: "tenant", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } },
      { insert: async () => { throw new Error("db slow"); }, spool: async (r) => { spooled.push(r); } });
    assert.equal(where, "spool");
    assert.equal(spooled.length, 1);
    assert.equal(await ledger.recordUsage({ tenantId: T, feature: "chat", provider: "openai", model: "m", keySource: "tenant", usage: null }, { insert: async () => { throw new Error("x"); }, spool: async () => { throw new Error("y"); } }), "lost");
  });
  it("retention roll-up preserves totals (T-36)", async () => {
    await withTenantContext(T, (tx) => tx.aiUsageEvent.deleteMany({ where: { tenantId: T } }));
    const old = new Date(Date.UTC(new Date().getUTCFullYear() - 2, 0, 15));
    await withTenantContext(T, (tx) => tx.aiUsageEvent.createMany({ data: [1, 2, 3].map(() => ({ tenantId: T, feature: "chat", provider: "openai", model: "gpt-4o-mini", keySource: "tenant", status: "ok", inputTokens: 100, outputTokens: 50, costMicro: 45, createdAt: old })) }));
    const r = await ledger.rollupOldEvents();
    assert.ok(r.rolled >= 3);
    const m = await withTenantContext(T, (tx) => tx.aiUsageMonthly.findFirstOrThrow({ where: { tenantId: T } }));
    assert.deepEqual([m.calls, Number(m.inputTokens), Number(m.outputTokens), Number(m.costMicro)], [3, 300, 150, 135]);
    assert.equal(await withTenantContext(T, (tx) => tx.aiUsageEvent.count({ where: { tenantId: T } })), 0);
  });
});

describe("warnings dedupe under concurrency (T-28)", () => {
  it("40 parallel claims send exactly one notification per (kind, period)", async () => {
    let sent = 0;
    const notifier = { send: async () => { sent++; } };
    const results = await Promise.all(Array.from({ length: 40 }, () => warn.warnOnce(T, "limit_80", "2026-11-20:msgs", {}, undefined, notifier)));
    assert.equal(results.filter(Boolean).length, 1);
    assert.equal(sent, 1);
    assert.equal((await warn.warnOnce(T, "limit_80", "2026-11-21:msgs", {}, undefined, notifier)), true, "a new period warns again");
    assert.equal((await warn.warnOnce(T, "limit_100", "2026-11-20:msgs", {}, undefined, notifier)), true, "a different threshold warns separately");
  });
  it("warning copy carries no key material", () => {
    for (const k of ["limit_80", "limit_100", "key_invalid", "out_of_credit", "fallback_on", "unmeasured_spike"] as const) {
      const c = warn.warningCopy(k, { provider: "openai", limit: "daily" });
      assert.ok(!/sk-|key ending|\*{3}/i.test(c.subject + c.body), k);
    }
  });
});

describe("gate with injected resolver/store: trial, own key, demo (T-02, T-05, T-20, T-23, T-26, T-27, T-34)", () => {
  const mkResolver = (over: Partial<Parameters<typeof keysMod.__setResolverDeps>[0] & object> = {}) => ({
    flagOn: () => true,
    tenant: async (id: string) => (id === "demo-x" ? { plan: "business", isDemo: true } : id === "std-x" ? { plan: "standard", isDemo: false } : { plan: "business", isDemo: false }),
    tenantKey: async (id: string) => (id === "own-x" ? { key: "OWN", status: "valid" } : null),
    platformKey: () => "PLATFORM",
    settings: async () => ({ killSwitch: false, transitionAt: null }),
    now: () => new Date(),
    ...over,
  });
  const mkDeps = (store: reserve.CounterStore, now = new Date("2026-11-18T12:00:00Z")) => ({ store, timezone: async () => "UTC", ledgerSince: async () => ({ spendMicro: 0, messages: 0 }), now: () => now, warn: async () => undefined });
  const legacyAllowed = async () => ({ allowed: true });
  const one = (tenantId: string, deps: ReturnType<typeof mkDeps>, legacy = legacyAllowed) => inCtx(tenantId, async () => { const d = await gate.gateReserve(tenantId, 0.002, legacy, deps); return { d, ctx: ctxMod.aiCtx()! }; });
  before(async () => {
    await withPlatformContext((tx) => tx.platformAiTrialSettings.upsert({ where: { id: "default" }, update: { weeklyMessages: 50, globalDailyCeiling: 500, killSwitch: false, transitionAt: null }, create: { id: "default" } }));
    trialMod.clearTrialSettingsCache();
  });
  after(() => keysMod.__setResolverDeps(null));

  it("80 parallel trial messages admit exactly the weekly limit of 50", async () => {
    keysMod.__setResolverDeps(mkResolver());
    const store = reserve.createMemoryCounterStore();
    const deps = mkDeps(store);
    const res = await Promise.all(Array.from({ length: 80 }, () => one("trial-x", deps)));
    assert.equal(res.filter((r) => r.d.allowed).length, 50);
    assert.equal(res.find((r) => !r.d.allowed)!.d.message, gate.AI_LIMIT_MESSAGE);
  });
  it("the week boundary resets exactly at Monday 00:00 UTC (T-23)", async () => {
    keysMod.__setResolverDeps(mkResolver());
    const store = reserve.createMemoryCounterStore();
    const sunday = new Date("2026-11-22T23:59:59.999Z"), monday = new Date("2026-11-23T00:00:00.000Z");
    for (let i = 0; i < 50; i++) await one("wk-x", mkDeps(store, sunday));
    assert.equal((await one("wk-x", mkDeps(store, sunday))).d.allowed, false);
    assert.equal((await one("wk-x", mkDeps(store, monday))).d.allowed, true, "new week must have a fresh count");
  });
  it("a failed message releases its trial count; a delivered one keeps it (T-34)", async () => {
    keysMod.__setResolverDeps(mkResolver());
    const store = reserve.createMemoryCounterStore();
    const deps = mkDeps(store);
    const a = await one("rel-x", deps);
    assert.equal(store.peek(`ai:trial:rel-x:w:${Math.floor(Date.parse("2026-11-16T00:00:00Z") / 1000)}:msgs`), 1);
    await gate.gateFinalize("failed", a.ctx, deps);
    assert.equal(store.peek(`ai:trial:rel-x:w:${Math.floor(Date.parse("2026-11-16T00:00:00Z") / 1000)}:msgs`), 0);
    const b = await one("rel-x", deps);
    await gate.gateFinalize("delivered", b.ctx, deps);
    assert.equal(store.peek(`ai:trial:rel-x:w:${Math.floor(Date.parse("2026-11-16T00:00:00Z") / 1000)}:msgs`), 1);
  });
  it("global ceiling stops every trial tenant; kill switch refuses (T-26)", async () => {
    keysMod.__setResolverDeps(mkResolver());
    await withPlatformContext((tx) => tx.platformAiTrialSettings.update({ where: { id: "default" }, data: { globalDailyCeiling: 3 } }));
    trialMod.clearTrialSettingsCache();
    const store = reserve.createMemoryCounterStore();
    const res = await Promise.all(["t1", "t2", "t3", "t4", "t5"].map((t) => one(t, mkDeps(store))));
    assert.equal(res.filter((r) => r.d.allowed).length, 3);
    await withPlatformContext((tx) => tx.platformAiTrialSettings.update({ where: { id: "default" }, data: { globalDailyCeiling: 500, killSwitch: true } }));
    trialMod.clearTrialSettingsCache();
    const k = await one("t9", mkDeps(reserve.createMemoryCounterStore()));
    assert.equal(k.d.allowed, false);
    assert.equal(k.d.message, gate.AI_UNAVAILABLE_MESSAGE);
    await withPlatformContext((tx) => tx.platformAiTrialSettings.update({ where: { id: "default" }, data: { killSwitch: false } }));
    trialMod.clearTrialSettingsCache();
  });
  it("Redis down: trial FAILS CLOSED (T-27)", async () => {
    keysMod.__setResolverDeps(mkResolver());
    const dead = { reserve: async () => { throw new Error("redis down"); }, release: async () => { throw new Error("redis down"); } };
    const r = await one("trial-x2", mkDeps(dead));
    assert.equal(r.d.allowed, false);
  });
  it("transition window keeps the legacy platform cap path (T-31)", async () => {
    keysMod.__setResolverDeps(mkResolver({ settings: async () => ({ killSwitch: false, transitionAt: new Date(Date.now() + 864e5) }) }));
    let legacyCalls = 0;
    const r = await one("trans-x", mkDeps(reserve.createMemoryCounterStore()), async () => { legacyCalls++; return { allowed: true }; });
    assert.deepEqual([r.d.allowed, legacyCalls], [true, 1]);
  });
  it("demo tenant: always the legacy path, flag on or off, even with a dead Redis store (T-05)", async () => {
    const dead = { reserve: async () => { throw new Error("redis down"); }, release: async () => { throw new Error("redis down"); } };
    for (const flagOn of [true, false]) {
      keysMod.__setResolverDeps(mkResolver({ flagOn: () => flagOn }));
      process.env.AI_BYOK_ENFORCED = flagOn ? "1" : "";
      let legacyCalls = 0;
      const r = await one("demo-x", mkDeps(dead), async () => { legacyCalls++; return { allowed: true }; });
      assert.deepEqual([r.d.allowed, legacyCalls], [true, 1], `flag ${flagOn}`);
    }
    process.env.AI_BYOK_ENFORCED = "1";
  });
  it("flag off: the legacy path is used for everyone and the gate touches nothing", async () => {
    process.env.AI_BYOK_ENFORCED = "";
    keysMod.__setResolverDeps(mkResolver({ flagOn: () => false }));
    let legacyCalls = 0;
    const store = reserve.createMemoryCounterStore();
    const r = await one("any-x", mkDeps(store), async () => { legacyCalls++; return { allowed: false }; });
    assert.deepEqual([r.d.allowed, legacyCalls], [false, 1]);
    process.env.AI_BYOK_ENFORCED = "1";
  });
  it("Startup/Standard direct call is refused with the polite message (T-04)", async () => {
    keysMod.__setResolverDeps(mkResolver());
    const r = await one("std-x", mkDeps(reserve.createMemoryCounterStore()));
    assert.deepEqual([r.d.allowed, r.d.code], [false, "ai_unavailable"]);
  });
  it("own key: no limits set = unlimited; daily message cap is enforced exactly under 50 parallel calls", async () => {
    keysMod.__setResolverDeps(mkResolver());
    // own-x has no settings row (unknown tenant for the settings reader) -> use the real tenant T with a real settings row
    keysMod.__setResolverDeps(mkResolver({ tenantKey: async () => ({ key: "OWN", status: "valid" }) }));
    await withTenantContext(T, (tx) => tx.tenantAiSettings.upsert({ where: { tenantId: T }, update: { dailyMessages: 7, dailySpendMicro: null, monthlySpendMicro: null, monthlyMessages: null }, create: { tenantId: T, dailyMessages: 7 } }));
    settingsMod.invalidateTenantAiSettings(T);
    const store = reserve.createMemoryCounterStore();
    const res = await Promise.all(Array.from({ length: 50 }, () => one(T, mkDeps(store))));
    assert.equal(res.filter((r) => r.d.allowed).length, 7);
    assert.equal(res.find((r) => !r.d.allowed)!.d.code, "ai_limit");
  });
  it("own key + Redis down: limits come from the ledger sum, not an open door (T-27)", async () => {
    keysMod.__setResolverDeps(mkResolver({ tenantKey: async () => ({ key: "OWN", status: "valid" }) }));
    const dead = { reserve: async () => { throw new Error("redis down"); }, release: async () => { throw new Error("redis down"); } };
    const under = { ...mkDeps(dead), ledgerSince: async () => ({ spendMicro: 0, messages: 3 }) };
    const over = { ...mkDeps(dead), ledgerSince: async () => ({ spendMicro: 0, messages: 7 }) };
    assert.equal((await one(T, under)).d.allowed, true);
    assert.equal((await one(T, over)).d.allowed, false);
  });
  it("own key spend: reserve then reconcile never ends above the cap; unmeasured keeps the reservation", async () => {
    keysMod.__setResolverDeps(mkResolver({ tenantKey: async () => ({ key: "OWN", status: "valid" }) }));
    await withTenantContext(T, (tx) => tx.tenantAiSettings.update({ where: { tenantId: T }, data: { dailyMessages: null, dailySpendMicro: BigInt(10_000) } }));
    settingsMod.invalidateTenantAiSettings(T);
    const store = reserve.createMemoryCounterStore();
    const deps = mkDeps(store);
    const day = "2026-11-18";
    const results = await Promise.all(Array.from({ length: 20 }, () => one(T, deps)));
    const admitted = results.filter((r) => r.d.allowed);
    assert.equal(admitted.length, 5); // 0.002 USD = 2000 micro each, cap 10000
    assert.equal(store.peek(`ai:co:${T}:d:${day}:spend`), 10000);
    for (const r of admitted) { r.ctx.recordedMicro = 450; await gate.gateFinalize("delivered", r.ctx, deps); }
    assert.equal(store.peek(`ai:co:${T}:d:${day}:spend`), 5 * 450, "reconcile must release the unused reservation");
    const um = (await one(T, deps)).ctx; um.unmeasured = 1; await gate.gateFinalize("delivered", um, deps);
    assert.equal(store.peek(`ai:co:${T}:d:${day}:spend`), 5 * 450 + 2000, "unmeasured keeps the reservation as the charge");
  });
  it("own key invalid + fallback NOT opted in: refused politely, never the trial/platform key (T-03)", async () => {
    keysMod.__setResolverDeps(mkResolver({ tenantKey: async () => ({ key: "OWN", status: "invalid" }) }));
    await withTenantContext(T, (tx) => tx.tenantAiSettings.update({ where: { tenantId: T }, data: { fallbackEnabled: false } }));
    settingsMod.invalidateTenantAiSettings(T);
    const r = await one(T, mkDeps(reserve.createMemoryCounterStore()));
    assert.deepEqual([r.d.allowed, r.d.code], [false, "ai_unavailable"]);
  });
});

describe("80% own-key warning, deduped (T-28 own-key part)", () => {
  it("one limit_80 email at 8 of 10 messages and one limit_100 on the refused 11th, even under a parallel burst", async () => {
    const sent: string[] = [];
    warn.__setWarningNotifier({ send: async (_t, kind) => void sent.push(kind) });
    keysMod.__setResolverDeps({ flagOn: () => true, tenant: async () => ({ plan: "business", isDemo: false }), tenantKey: async () => ({ key: "OWN", status: "valid" }), platformKey: () => "P", settings: async () => ({ killSwitch: false, transitionAt: null }), now: () => new Date() } as never);
    await withTenantContext(T, (tx) => tx.tenantAiSettings.upsert({ where: { tenantId: T }, update: { dailyMessages: 10, monthlyMessages: null, dailySpendMicro: null, monthlySpendMicro: null }, create: { tenantId: T, dailyMessages: 10 } }));
    settingsMod.invalidateTenantAiSettings(T);
    const store = reserve.createMemoryCounterStore();
    const deps = { store, timezone: async () => "UTC", ledgerSince: async () => ({ spendMicro: 0, messages: 0 }), now: () => new Date("2026-11-18T12:00:00Z"), warn: (t: string, k: never, p: string, d: never) => warn.warnOnce(t, k, p, d) };
    const run = () => inCtx(T, () => gate.gateReserve(T, 0.002, async () => ({ allowed: true }), deps as never));
    const first7 = [];
    for (let i = 0; i < 7; i++) first7.push(await run());
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(sent.filter((k) => k === "limit_80").length, 0, "no warning below 80%");
    const burst = await Promise.all(Array.from({ length: 8 }, () => run())); // messages 8..15: 3 admitted (8,9,10), 5 refused
    assert.equal(first7.every((r) => r.allowed), true);
    assert.equal(burst.filter((r) => r.allowed).length, 3);
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(sent.filter((k) => k === "limit_80").length, 1, `limit_80 emails: ${sent.join(",")}`);
    assert.equal(sent.filter((k) => k === "limit_100").length, 1, `limit_100 emails: ${sent.join(",")}`);
    warn.__setWarningNotifier({ send: async () => undefined });
    keysMod.__setResolverDeps(null);
  });
});

describe("T-35: gate latency and store touches", () => {
  it("200 warm own-key reservations: p95 under 50 ms, exactly one counter reservation per message", async () => {
    keysMod.__setResolverDeps({ flagOn: () => true, tenant: async () => ({ plan: "business", isDemo: false }), tenantKey: async () => ({ key: "OWN", status: "valid" }), platformKey: () => "P", settings: async () => ({ killSwitch: false, transitionAt: null }), now: () => new Date() } as never);
    await withTenantContext(T, (tx) => tx.tenantAiSettings.update({ where: { tenantId: T }, data: { dailyMessages: 100000, dailySpendMicro: null, monthlySpendMicro: null, monthlyMessages: null } }));
    settingsMod.invalidateTenantAiSettings(T);
    const inner = reserve.createMemoryCounterStore();
    let calls = 0;
    const store = { reserve: async (...a: Parameters<typeof inner.reserve>) => (calls++, inner.reserve(...a)), release: inner.release };
    const deps = { store, timezone: async () => "UTC", ledgerSince: async () => ({ spendMicro: 0, messages: 0 }), now: () => new Date("2026-11-18T12:00:00Z"), warn: async () => undefined };
    await inCtx(T, () => gate.gateReserve(T, 0.002, async () => ({ allowed: true }), deps as never)); // warm the settings cache
    calls = 0;
    const lat: number[] = [];
    for (let i = 0; i < 200; i++) {
      const t0 = performance.now();
      await inCtx(T, () => gate.gateReserve(T, 0.002, async () => ({ allowed: true }), deps as never));
      lat.push(performance.now() - t0);
    }
    lat.sort((a, b) => a - b);
    assert.ok(lat[190] < 50, `p95 ${lat[190].toFixed(2)} ms`);
    assert.equal(calls, 200, "one counter reservation per message");
    keysMod.__setResolverDeps(null);
  });
});

describe("T-14: a model the owner's key cannot use is rejected on save", () => {
  it("checkModelOnOwnKey: unavailable -> rejected with the reason; available -> ok; no key -> nothing to check", async () => {
    assert.deepEqual(await svc.checkModelOnOwnKey(T, "gpt-4o"), { ok: true }, "no key stored yet");
    await svc.saveProviderKey({ tenantId: T, actor, provider: "openai", key: CANARY }, okValidate);
    const seen: Array<[string, string | null]> = [];
    const unavailable = async (_p: string, k: string, m: string | null) => (seen.push([k === CANARY ? "own" : "?", m]), { ok: false as const, reason: "model_unavailable" as const, message: "x" });
    const r = await svc.checkModelOnOwnKey(T, "gpt-4o", unavailable as never);
    assert.deepEqual([r.ok, !r.ok && r.reason], [false, "model_unavailable"]);
    assert.deepEqual(seen, [["own", "gpt-4o"]]);
    assert.deepEqual(await svc.checkModelOnOwnKey(T, "gpt-4o", okValidate as never), { ok: true });
    await svc.removeProviderKey({ tenantId: T, actor, provider: "openai" });
  });
});

describe("T-15: embedding model mismatch is blocked, with a re-index action", () => {
  it("a document built with another model is hidden from retrieval, flagged in the list, and re-index clears vectors and queues it", async () => {
    const { retrieveRelevantChunks } = await import("../../lib/rag/retrieve");
    const { listDocuments } = await import("../../lib/rag/documents-view");
    const rdb = await import("../../lib/rag/db");
    const { EMBEDDING_MODEL } = await import("../../lib/rag/constants");
    const { inngest } = await import("../../lib/inngest/client");
    (inngest as unknown as { send: unknown }).send = async () => ({ ids: [] });
    const uid = `u-ri-${stamp}`;
    await withTenantContext(T, (tx) => tx.user.create({ data: { id: uid, tenantId: T, roles: ["tenant_owner"], name: "RI", email: `ri@${sub("a")}.example.test`, passwordHash: "x" } }));
    const doc = await withTenantContext(T, (tx) => tx.tenantDocument.create({ data: { tenantId: T, fileName: "old.pdf", fileUrl: "https://example.invalid/x", uploadedBy: uid, status: "ready", embeddingModel: "text-embedding-ada-002" } }));
    const chunk = await withTenantContext(T, (tx) => tx.documentChunk.create({ data: { tenantId: T, documentId: doc.id, content: "tomato blight treatment", chunkIndex: 0 } }));
    const vec = `[${Array.from({ length: 1536 }, (_, i) => (i === 0 ? 1 : 0)).join(",")}]`;
    await withTenantContext(T, (tx) => tx.$executeRaw`UPDATE "DocumentChunk" SET embedding = ${vec}::vector WHERE id = ${chunk.id}`);
    const q = Array.from({ length: 1536 }, (_, i) => (i === 0 ? 1 : 0));
    assert.equal((await retrieveRelevantChunks(T, q, 5)).length, 0, "an old-model document must not be searched with new-model vectors");
    const listed = (await listDocuments(T)).documents.find((d) => d.id === doc.id);
    assert.equal(listed?.needsReindex, true);
    // a current-model document IS found
    await withTenantContext(T, (tx) => tx.tenantDocument.update({ where: { id: doc.id }, data: { embeddingModel: EMBEDDING_MODEL } }));
    assert.equal((await retrieveRelevantChunks(T, q, 5)).length, 1);
    assert.equal((await listDocuments(T)).documents.find((d) => d.id === doc.id)?.needsReindex, false);
    // legacy NULL stays searchable (no behaviour change for existing documents)
    await withTenantContext(T, (tx) => tx.tenantDocument.update({ where: { id: doc.id }, data: { embeddingModel: null } }));
    assert.equal((await retrieveRelevantChunks(T, q, 5)).length, 1);
    // re-index action through the real route
    await withTenantContext(T, (tx) => tx.tenantDocument.update({ where: { id: doc.id }, data: { embeddingModel: "text-embedding-ada-002" } }));
    const route = await import("../../app/api/dashboard/ai/documents/[id]/reindex/route");
    const r1 = await asRole(T, sub("a"), ["tenant_owner"], { params: { id: doc.id } }, { method: "POST" }, route);
    assert.equal(r1.status, 200, JSON.stringify(r1.json));
    const after = await withTenantContext(T, async (tx) => ({ d: await tx.tenantDocument.findUniqueOrThrow({ where: { id: doc.id } }), n: (await tx.$queryRaw<{ n: number }[]>`SELECT count(embedding)::int AS n FROM "DocumentChunk" WHERE "documentId" = ${doc.id}`)[0].n }));
    assert.deepEqual([after.d.status, after.d.embeddingModel, after.d.lastProcessedStep, after.n], ["processing", null, "chunkText", 0]);
    const r2 = await asRole(T, sub("a"), ["tenant_owner"], { params: { id: doc.id } }, { method: "POST" }, route);
    assert.equal(r2.status, 409, "a second click must not start a second run");
    assert.equal(await rdb.markForReindex(T, doc.id, EMBEDDING_MODEL), false);
    // a role that cannot manage documents is refused
    assert.ok([401, 403].includes((await asRole(T, sub("a"), ["order_manager"], { params: { id: doc.id } }, { method: "POST" }, route)).status));
  });
});

describe("T-25: trial lifetime embedding budget", () => {
  it("parallel uploads cannot overshoot the budget; real usage corrects the estimate; failures give the tokens back; own keys are untouched", async () => {
    const { withTrialEmbeddingBudget } = await import("../../lib/ai/byok/trial-embedding");
    await withPlatformContext((tx) => tx.platformAiTrialSettings.update({ where: { id: "default" }, data: { embeddingBudget: 1000, killSwitch: false } }));
    trialMod.clearTrialSettingsCache();
    await withTenantContext(T2, (tx) => tx.tenantAiTrialUsage.deleteMany({ where: { tenantId: T2 } }));
    const call = (real: number | null) => async () => ({ usage: real === null ? null : { prompt_tokens: real } });
    const used = async () => Number((await withTenantContext(T2, (tx) => tx.tenantAiTrialUsage.findUnique({ where: { tenantId: T2 } })))?.embeddingTokensUsed ?? 0);
    const ok = await Promise.allSettled(Array.from({ length: 10 }, () => withTrialEmbeddingBudget(T2, "trial", 600, call(100))));
    assert.equal(ok.filter((r) => r.status === "fulfilled").length >= 1, true);
    // 600 estimated each, 1000 budget: at most one is admitted at a time; after correction to 100 more fit. The counter must never exceed the budget.
    assert.ok((await used()) <= 1000, `used ${await used()}`);
    await withTenantContext(T2, (tx) => tx.tenantAiTrialUsage.deleteMany({ where: { tenantId: T2 } }));
    const burst = await Promise.allSettled(Array.from({ length: 10 }, () => withTrialEmbeddingBudget(T2, "trial", 600, async () => { await new Promise((r) => setTimeout(r, 400)); return { usage: { prompt_tokens: 100 } }; })));
    assert.equal(burst.filter((r) => r.status === "fulfilled").length, 1, "only one 600-token reservation fits in 1000 while calls overlap");
    const refused = burst.find((r) => r.status === "rejected") as PromiseRejectedResult;
    assert.match(String(refused.reason?.userMessage ?? refused.reason?.message), /trial/i);
    assert.equal(await used(), 100, "corrected to the provider-reported 100 tokens");
    await assert.rejects(() => withTrialEmbeddingBudget(T2, "trial", 600, async () => { throw new Error("provider 500"); }), /provider 500/);
    assert.equal(await used(), 100, "a failed call gives its reservation back");
    // own key / demo: the budget is not touched and not enforced
    const r = await withTrialEmbeddingBudget(T2, "tenant", 999999, call(5));
    assert.deepEqual(r, { usage: { prompt_tokens: 5 } });
    assert.equal(await used(), 100);
    await withPlatformContext((tx) => tx.platformAiTrialSettings.update({ where: { id: "default" }, data: { embeddingBudget: 100000 } }));
    trialMod.clearTrialSettingsCache();
    await withTenantContext(T2, (tx) => tx.tenantAiTrialUsage.deleteMany({ where: { tenantId: T2 } }));
  });
});

describe("Kindwise reserve: real remaining credits gate trial diagnosis, failing closed", () => {
  it("unverifiable or below the reserve (20) refuses without consuming the pool; at the reserve it admits", async () => {
    keysMod.__setResolverDeps(null);
    trialMod.clearTrialSettingsCache();
    keysMod.clearKeyCache();
    await withTenantContext(T2, (tx) => tx.tenantAiTrialUsage.deleteMany({ where: { tenantId: T2 } }));
    const legacy = async () => { throw new Error("legacy must not be used for a trial tenant"); };
    const ask = () => inCtx(T2, () => diag.diagnosisReserve(T2, legacy as never));
    diag.__setKindwiseReader(async () => null); // endpoint down / unverifiable
    assert.equal((await ask()).allowed, false);
    diag.__setKindwiseReader(async () => ({ remaining: 19 }));
    assert.equal((await ask()).allowed, false);
    const used0 = (await withTenantContext(T2, (tx) => tx.tenantAiTrialUsage.findUnique({ where: { tenantId: T2 } })))?.diagnosesUsed ?? 0;
    assert.equal(used0, 0, "a refused diagnosis must not consume a pool slot");
    diag.__setKindwiseReader(async () => ({ remaining: 20 }));
    await inCtx(T2, async () => {
      assert.equal((await diag.diagnosisReserve(T2, legacy as never)).allowed, true);
      await diag.diagnosisRelease(T2, async () => undefined); // same context, as in production
    });
    diag.__setKindwiseReader(async () => ({ remaining: 100 }));
  });
});

describe("trial diagnosis pool (T-24)", () => {
  it("12 parallel trial diagnoses admit exactly the lifetime pool (3); a release gives one back", async () => {
    keysMod.__setResolverDeps(null);
    trialMod.clearTrialSettingsCache();
    keysMod.clearKeyCache();
    const legacy = async () => { throw new Error("legacy must not be used for a trial tenant"); };
    const results = await Promise.all(Array.from({ length: 12 }, () => inCtx(T2, () => diag.diagnosisReserve(T2, legacy as never))));
    assert.equal(results.filter((r) => r.allowed).length, 3);
    await inCtx(T2, async () => { await diag.diagnosisReserve(T2, legacy as never).catch(() => 0); await diag.diagnosisRelease(T2, async () => undefined); });
    const used = await withTenantContext(T2, (tx) => tx.tenantAiTrialUsage.findUniqueOrThrow({ where: { tenantId: T2 } }));
    assert.equal(used.diagnosesUsed, 2);
  });
});

describe("tenant hard delete purges keys and ledger (T-37)", () => {
  it("rows are gone after hardDeleteTenant", async () => {
    const { hardDeleteTenant, purgeDeps } = await import("../../lib/inngest/functions/tenant-deletion-expiry");
    purgeDeps.destroyAsset = async () => true;
    purgeDeps.purgeAssets = async (id) => ({ tenantId: id, ok: true, deleted: 0, calls: 0, retries: 0, foldersDeleted: 0, errors: [] });
    keysMod.__setResolverDeps(null);
    await svc.saveProviderKey({ tenantId: T, actor, provider: "openai", key: CANARY }, okValidate);
    await ledger.recordUsage({ tenantId: T, feature: "chat", provider: "openai", model: "gpt-4o-mini", keySource: "tenant", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } });
    await withTenantContext(T, (tx) => tx.tenantAiSettings.upsert({ where: { tenantId: T }, update: {}, create: { tenantId: T } }));
    await prisma.tenant.update({ where: { id: T }, data: { deletedAt: new Date(Date.now() - 40 * 864e5), deletionRecoveryExpiresAt: new Date(Date.now() - 864e5) } });
    const r = await hardDeleteTenant(T);
    assert.equal(r.result, "purged");
    const left = await withPlatformContext(async (tx) => ({ ev: await tx.aiUsageEvent.count({ where: { tenantId: T } }) }));
    const k = await withTenantContext(T, async (tx) => ({ keys: await tx.tenantAiKey.count({ where: { tenantId: T } }), s: await tx.tenantAiSettings.count({ where: { tenantId: T } }), w: await tx.aiWarningState.count({ where: { tenantId: T } }) }));
    assert.deepEqual([left.ev, k.keys, k.s, k.w], [0, 0, 0, 0]);
  });
});
