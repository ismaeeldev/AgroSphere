/* eslint-disable @typescript-eslint/no-explicit-any */
// Module 17 step 5: the REAL /api/dashboard/editor/session route + verifyEditorSession revocation, on throwaway tenants.
// Run: node --env-file=.env.local --import tsx --test --test-force-exit tests/module17-editor/fr-m17-editor-token-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { actAs, isolated, call, installSessionStub } from "../helpers/r12i.mts";

installSessionStub();
const H = await import("../helpers/audit-a.mts");
const { withTenantContext } = await import("../../lib/auth-db");
const { verifyEditorSession, __resetEditorSessionCache, signEditorToken, EDITOR_COOKIE_NAME } = await import("../../lib/cms/editor-token");
const route: any = await import("../../app/api/dashboard/editor/session/route");
const A = await H.seedTenant("business", [10], [50]);
const B = await H.seedTenant("business", [10], [50]);
after(async () => { await H.purgeAll(A.T).catch(() => undefined); await H.purgeAll(B.T).catch(() => undefined); });

const roleName: Record<string, string> = { owner: "tenant_owner", admin: "tenant_admin", fin: "finance_manager", pm: "product_manager", cm: "content_manager" };
const go = (fx: typeof A, role: string, method: string, o: { origin?: string | null; impersonate?: boolean } = {}) =>
  isolated(async () => {
    actAs({ id: (fx as any)[role], tenantId: fx.T, roles: [roleName[role]], isImpersonation: o.impersonate } as any);
    return call(route, { method, tenantId: fx.T, subdomain: fx.sub, origin: o.origin });
  });
const svOf = (fx: typeof A, role: string) => withTenantContext(fx.T, (tx) => tx.user.findUniqueOrThrow({ where: { id: (fx as any)[role] }, select: { sessionVersion: true } })).then((u) => u.sessionVersion);
const setUser = (fx: typeof A, role: string, data: any) => withTenantContext(fx.T, (tx) => tx.user.update({ where: { id: (fx as any)[role] }, data }));

describe("editor session route", () => {
  it("allowed roles get 200 + expiresAt; others 403", async () => {
    for (const r of ["owner", "admin", "cm"]) { const x = await go(A, r, "POST"); assert.equal(x.status, 200, r); assert.ok(x.json.expiresAt); }
    for (const r of ["fin", "pm"]) assert.equal((await go(A, r, "POST")).status, 403, r);
  });
  it("missing Origin and cross-origin rejected", async () => {
    assert.equal((await go(A, "owner", "POST", { origin: null })).status, 403);
    assert.equal((await go(A, "owner", "POST", { origin: "https://evil.example" })).status, 403);
  });
  it("impersonation is read-only", async () => {
    assert.equal((await go(A, "owner", "POST", { impersonate: true })).status, 403);
  });
  it("DELETE returns 204", async () => { assert.equal((await go(A, "owner", "DELETE")).status, 204); });
  it("cookie: raw handler response sets and clears agrosphere_editor_token", async () => {
    const { NextRequest } = await import("next/server");
    const mk = (m: string) => new NextRequest(`http://${A.sub}.localhost:3000/api/x`, { method: m, headers: { "x-tenant-id": A.T, "x-tenant-subdomain": A.sub, origin: `http://${A.sub}.localhost:3000`, "content-type": "application/json" } });
    const set = await isolated(async () => { actAs({ id: A.owner, tenantId: A.T, roles: ["tenant_owner"] } as any); return route.POST(mk("POST")); });
    const sc = set.headers.get("set-cookie") ?? "";
    assert.match(sc, new RegExp(`${EDITOR_COOKIE_NAME}=`)); assert.match(sc, /HttpOnly/i); assert.match(sc, /SameSite=lax/i); assert.match(sc, /Path=\//); assert.ok(!/Domain=/i.test(sc));
    const token = /agrosphere_editor_token=([^;]+)/.exec(sc)![1];
    __resetEditorSessionCache();
    assert.equal((await verifyEditorSession(A.T, token))?.userId, A.owner);
    const del = await isolated(async () => { actAs({ id: A.owner, tenantId: A.T, roles: ["tenant_owner"] } as any); return route.DELETE(mk("DELETE")); });
    assert.match(del.headers.get("set-cookie") ?? "", /agrosphere_editor_token=;|Max-Age=0/i);
  });
  it("rate limit 10/min/user, per user", async () => {
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await go(A, "admin", "POST")).status; // 1 earlier call already counted above
    assert.equal(last, 429);
    assert.equal((await go(B, "owner", "POST")).status, 200);
  });
  it("kill switches: env and Tenant.liveEditorDisabled", async () => {
    process.env.LIVE_EDITOR_DISABLED = "1";
    const r = await go(B, "owner", "POST"); delete process.env.LIVE_EDITOR_DISABLED;
    assert.equal(r.status, 403); assert.equal(r.json.error, "editor_disabled");
    await withTenantContext(B.T, (tx) => tx.tenant.update({ where: { id: B.T }, data: { liveEditorDisabled: true } }));
    const r2 = await go(B, "owner", "POST");
    assert.equal(r2.status, 403); assert.equal(r2.json.error, "editor_disabled");
    await withTenantContext(B.T, (tx) => tx.tenant.update({ where: { id: B.T }, data: { liveEditorDisabled: false } }));
  });
});

describe("editor session route: tier flag (17.14 M2)", () => {
  it("live_editor disabled for the tier -> 403 editor_disabled; restored -> 200", async () => {
    const { prisma } = await import("../../lib/prisma");
    const { invalidateFeatureFlags } = await import("../../lib/billing/feature-flags");
    const tier = (await prisma.tenant.findUniqueOrThrow({ where: { id: B.T }, select: { plan: true } })).plan;
    const prev = await prisma.featureFlag.findUnique({ where: { tier_featureKey: { tier, featureKey: "live_editor" } } });
    try {
      await prisma.featureFlag.upsert({ where: { tier_featureKey: { tier, featureKey: "live_editor" } }, create: { tier, featureKey: "live_editor", enabled: false }, update: { enabled: false } });
      await invalidateFeatureFlags([{ tier, featureKey: "live_editor" }]);
      const r = await go(B, "cm", "POST");
      assert.equal(r.status, 403); assert.equal(r.json.error, "editor_disabled");
    } finally {
      if (prev) await prisma.featureFlag.update({ where: { id: prev.id }, data: { enabled: prev.enabled } });
      else await prisma.featureFlag.delete({ where: { tier_featureKey: { tier, featureKey: "live_editor" } } }).catch(() => undefined);
      await invalidateFeatureFlags([{ tier, featureKey: "live_editor" }]);
    }
    assert.equal((await go(B, "cm", "POST")).status, 200);
  });
});

describe("verifyEditorSession revocation", () => {
  it("valid, then cross-tenant, role removed, sessionVersion bump, blocked", async () => {
    __resetEditorSessionCache();
    const sv = await svOf(A, "cm");
    const tok = signEditorToken(A.T, A.cm, sv);
    assert.ok(await verifyEditorSession(A.T, tok));
    assert.equal(await verifyEditorSession(B.T, tok), null, "cross-tenant");
    // cached for 30 s: a role change is not seen until the cache resets
    await setUser(A, "cm", { roles: ["customer"] });
    assert.ok(await verifyEditorSession(A.T, tok), "still cached");
    __resetEditorSessionCache();
    assert.equal(await verifyEditorSession(A.T, tok), null, "role removed");
    await setUser(A, "cm", { roles: ["content_manager"] });
    __resetEditorSessionCache();
    assert.ok(await verifyEditorSession(A.T, tok), "role restored");
    await setUser(A, "cm", { sessionVersion: { increment: 1 } });
    __resetEditorSessionCache();
    assert.equal(await verifyEditorSession(A.T, tok), null, "sessionVersion bumped");
    const tok2 = signEditorToken(A.T, A.cm, await svOf(A, "cm"));
    assert.ok(await verifyEditorSession(A.T, tok2));
    await setUser(A, "cm", { isBlocked: true, blockedAt: new Date() });
    __resetEditorSessionCache();
    assert.equal(await verifyEditorSession(A.T, tok2), null, "blocked");
  });
  it("token for a user of another tenant id is rejected", async () => {
    __resetEditorSessionCache();
    assert.equal(await verifyEditorSession(A.T, signEditorToken(A.T, B.owner, 0)), null);
  });
});
