// SA-A-06 / SA-A-07: MFA step-up. (1) unit: tokens are bound to user AND platform session, expire, resist tampering, and refuse to sign without
// AUTH_SECRET (no dev fallback). (2) inventory: EVERY mutating /api/super-admin route is classified as step-up-required or deliberately not
// (with a reason), so a new route forces a decision. (3) runtime: each required route answers 403 mfa_step_up_required for a platform
// owner with a fresh MFA session but no step-up proof; a proof issued for session A does not work with session B; a valid proof passes.
// Real Neon (throwaway platform user only). Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-a-step-up-db.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { installCookieJar, jar, createPlatformUser, mkSession, callPlatform, cleanupPlatformUsers } from "../helpers/superadmin-a.mts";

installCookieJar();

// route (relative to app/api/super-admin) -> methods that REQUIRE a step-up proof
const REQUIRED: Record<string, string[]> = {
  "billing/features": ["PUT"],
  "billing/grace": ["PUT"],
  "billing/plans/[tier]": ["PUT"],
  "settings/ai": ["PUT"],
  "moderation/[id]/resolve": ["POST"], // reject only (other actions are routine triage)
  "observability/incidents/[id]/notify-tenants": ["POST"],
  "settings/flags": ["PUT"],
  "settings/marketing/legal": ["PUT"],
  "settings/seeds": ["PUT"],
  "settings/staff/[id]": ["DELETE"],
  "settings/staff": ["POST"],
  "tenants/[id]/approve": ["POST"],
  "tenants/[id]/delete": ["POST"],
  "tenants/[id]/impersonate": ["POST"],
  "tenants/[id]/owner-mfa-reset": ["POST"],
  "tenants/[id]/reactivate": ["POST"],
  "tenants/[id]/regulatory": ["POST"],
  "tenants/[id]/reject": ["POST"],
  "tenants/[id]/reserve-tier": ["POST"],
  "tenants/[id]/restore": ["POST"],
  "tenants/[id]/suspend": ["POST"],
};
const GET_REQUIRED = ["audit/export"];
// Deliberately NOT step-up gated, with the reason (reversible / low blast radius / routine, and always audited).
const NOT_REQUIRED: Record<string, string> = {
  "analytics/dormant-rule": "analytics display threshold only (flags dormant tenants in a list), audited, trivially reversible",
  "moderation/[id]/reopen": "undoes a resolution back to the queue; no tenant-visible effect, audited",
  "observability/cost-alerts/[id]": "marks an AI-cost anomaly reviewed; no tenant impact",
  "observability/incidents/[id]": "status/postmortem edit of an internal incident (tenant e-mail is the gated notify-tenants route)",
  "observability/incidents": "opens an internal incident record",
  "settings/announcements/[id]": "announcement edit/retire: reversible, audited",
  "settings/announcements": "announcement create: reversible, audited",
  "settings/marketing": "marketing copy: versioned with rollback, audited (legal text IS gated)",
  "support/[id]/assign": "ticket routing",
  "support/[id]/notes": "internal note",
  "support/[id]/replies": "routine support reply (state machine bounded)",
  "support/[id]/status": "routine ticket transition",
  "tenants/[id]/resend-invite": "re-sends the set-password mail to the tenant's already-recorded owner e-mail only",
  "tenants/[id]/update": "profile edits (name/category/reg no.) are ungated; plan and price-override changes are gated INSIDE the route (asserted below)",
  "tenants": "creates a PENDING tenant that still needs the (gated) approve step",
};

function walk(d: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name === "route.ts") out.push(p);
  }
  return out;
}

describe("step-up inventory (every mutating super-admin route is classified)", () => {
  it("no unclassified mutating route; no stale entries", () => {
    const base = path.join("app", "api", "super-admin");
    const found: Record<string, string[]> = {};
    for (const f of walk(base)) {
      const src = fs.readFileSync(f, "utf8");
      const methods = [...src.matchAll(/export (?:const|async function) (POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]);
      if (methods.length) found[path.relative(base, path.dirname(f)).replace(/\\/g, "/")] = methods;
    }
    const classified = new Set([...Object.keys(REQUIRED), ...Object.keys(NOT_REQUIRED)]);
    const unclassified = Object.keys(found).filter((r) => !classified.has(r));
    assert.deepEqual(unclassified, [], "classify new mutating routes as REQUIRED or NOT_REQUIRED (with a reason)");
    const stale = [...classified].filter((r) => !(r in found));
    assert.deepEqual(stale, [], "stale entries");
    for (const [r, ms] of Object.entries(REQUIRED)) assert.deepEqual(found[r].filter((m) => ms.includes(m)), ms, r);
  });
});

describe("step-up token unit", async () => {
  const mod = await import("../../lib/guards/require-recent-mfa");
  const { stepUpBinder, PLATFORM_SESSION_COOKIE_NAME } = await import("../../lib/guards/step-up");
  const { platformSessionCookie } = await import("../../lib/auth/platform-auth");
  const { prisma } = await import("../../lib/prisma");
  after(() => prisma.$disconnect());

  it("issues a user+session bound proof that verifies, and nothing else does", () => {
    const t = mod.issueStepUpToken("u1", "binderA");
    assert.equal(mod.verifyStepUpToken(t, "u1", "binderA"), true);
    assert.equal(mod.verifyStepUpToken(t, "u1", "binderB"), false, "other session");
    assert.equal(mod.verifyStepUpToken(t, "u2", "binderA"), false, "other user");
    assert.equal(mod.verifyStepUpToken(t, "u1", null), false, "no session");
    assert.equal(mod.verifyStepUpToken(t, "u1", ""), false);
    assert.equal(mod.verifyStepUpToken(t + "0", "u1", "binderA"), false);
    const [u, ts, h] = t.split(".");
    assert.equal(mod.verifyStepUpToken(`${u}.${Number(ts) + 1}.${h}`, "u1", "binderA"), false, "retimed");
    assert.equal(mod.verifyStepUpToken(`${u}.${ts}.${"0".repeat(64)}`, "u1", "binderA"), false, "forged mac");
    assert.equal(mod.verifyStepUpToken("", "u1", "binderA"), false);
    assert.equal(mod.verifyStepUpToken(null, "u1", "binderA"), false);
  });
  it("expires after the TTL and rejects future-dated proofs", () => {
    const now = new Date();
    const t = mod.issueStepUpToken("u1", "b", now);
    assert.equal(mod.verifyStepUpToken(t, "u1", "b", new Date(now.getTime() + 9 * 60_000)), true);
    assert.equal(mod.verifyStepUpToken(t, "u1", "b", new Date(now.getTime() + 11 * 60_000)), false);
    assert.equal(mod.verifyStepUpToken(t, "u1", "b", new Date(now.getTime() - 60_000)), false, "future-dated");
  });
  it("refuses to sign or verify without AUTH_SECRET (no dev fallback in any NODE_ENV)", () => {
    for (const env of ["development", "test", "staging", "production", undefined]) {
      assert.throws(() => mod.stepUpSecret({ NODE_ENV: env }), /AUTH_SECRET/, String(env));
      assert.throws(() => mod.stepUpSecret({ NODE_ENV: env, AUTH_SECRET: "short" }), /AUTH_SECRET/, "short secret " + String(env));
    }
    assert.equal(mod.stepUpSecret({ AUTH_SECRET: "x".repeat(32) }), "x".repeat(32));
  });
  it("the duplicated cookie name matches the real platform cookie; binder comes from the session cookie only", () => {
    assert.equal(PLATFORM_SESSION_COOKIE_NAME, platformSessionCookie.name);
    assert.equal(stepUpBinder(new Request("http://x/", { headers: { cookie: "a=b" } })), null);
    assert.match(stepUpBinder(new Request("http://x/", { headers: { cookie: `${PLATFORM_SESSION_COOKIE_NAME}=raw` } }))!, /^[0-9a-f]{64}$/);
  });
});

describe("step-up on real routes", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { generateSecret, generate } = await import("otplib");
  const secret = generateSecret();
  let owner: { id: string; email: string };
  let sessA: Awaited<ReturnType<typeof mkSession>>;
  let sessB: Awaited<ReturnType<typeof mkSession>>;
  const load = async (rel: string) => import(`../app/api/super-admin/${rel}/route`);
  const params = { id: "nonexistent-id", tier: "business" };

  before(async () => {
    owner = await createPlatformUser(["platform_owner"], { mfaSecretPlain: secret });
    sessA = await mkSession(owner.id, { mfaVerifiedAt: new Date() });
    sessB = await mkSession(owner.id, { mfaVerifiedAt: new Date() });
    jar.platform = sessA.raw;
  });
  after(async () => {
    await cleanupPlatformUsers();
    await prisma.$disconnect();
  });

  it("every REQUIRED route answers 403 mfa_step_up_required without a proof", async () => {
    jar.platform = sessA.raw;
    const failures: string[] = [];
    for (const [rel, methods] of Object.entries(REQUIRED)) {
      const mod = await load(rel);
      for (const m of methods) {
        const body = rel.startsWith("moderation") ? { action: "reject", reason: "x".repeat(12) } : {};
        const r = await callPlatform(mod, m, `/api/super-admin/${rel}`, { cookie: sessA.raw, body, params });
        if (!(r.status === 403 && r.json.error === "mfa_step_up_required")) failures.push(`${m} ${rel} -> ${r.status} ${r.json.error}`);
      }
    }
    for (const rel of GET_REQUIRED) {
      const r = await callPlatform(await load(rel), "GET", `/api/super-admin/${rel}`, { cookie: sessA.raw, params });
      if (!(r.status === 403 && r.json.error === "mfa_step_up_required")) failures.push(`GET ${rel} -> ${r.status} ${r.json.error}`);
    }
    assert.deepEqual(failures, []);
  });

  it("tenants/[id]/update gates money changes (plan / custom price) but not plain profile edits", async () => {
    const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
    const sub = `saa${Date.now().toString(36)}`;
    const tid = await createTenant(sub, "startup", "SA-A update gate");
    try {
      jar.platform = sessA.raw;
      const upd = await load("tenants/[id]/update");
      const plan = await callPlatform(upd, "POST", "/x", { cookie: sessA.raw, body: { plan: "standard" }, params: { id: tid } });
      assert.equal(plan.status, 403);
      assert.equal(plan.json.error, "mfa_step_up_required");
      const price = await callPlatform(upd, "POST", "/x", { cookie: sessA.raw, body: { customPriceOverride: 12, reason: "negotiated deal ok" }, params: { id: tid } });
      assert.equal(price.status, 403);
      const profile = await callPlatform(upd, "POST", "/x", { cookie: sessA.raw, body: { name: "SA-A update gate 2" }, params: { id: tid } });
      assert.equal(profile.status, 200, JSON.stringify(profile.json));
    } finally {
      await purgeTenant(tid);
    }
  });

  it("a proof issued in session A works in A, not in session B, and not for another user", async () => {
    jar.platform = sessA.raw;
    const stepUp = await import("../../app/api/platform/mfa/step-up/route");
    const issue = await callPlatform(stepUp, "POST", "/api/platform/mfa/step-up", { cookie: sessA.raw, body: { token: await generate({ secret }) } });
    assert.equal(issue.status, 200, JSON.stringify(issue.json));
    const setCookie = issue.res.headers.get("set-cookie") ?? "";
    assert.match(setCookie, /agrosphere\.platform-mfa-stepup=/);
    assert.match(setCookie, /SameSite=strict/i);
    assert.match(setCookie, /HttpOnly/i);
    const proof = decodeURIComponent(/agrosphere\.platform-mfa-stepup=([^;]+)/.exec(setCookie)![1]);
    const restore = await load("tenants/[id]/restore");
    const cookieA = `agrosphere.platform-session-token=${sessA.raw}; agrosphere.platform-mfa-stepup=${encodeURIComponent(proof)}`;
    const okA = await callPlatform(restore, "POST", "/x", { cookie: sessA.raw, body: {}, params, headers: { cookie: cookieA } });
    assert.equal(okA.status, 404, "step-up passed, tenant is unknown: " + JSON.stringify(okA.json));
    jar.platform = sessB.raw;
    const cookieB = `agrosphere.platform-session-token=${sessB.raw}; agrosphere.platform-mfa-stepup=${encodeURIComponent(proof)}`;
    const replay = await callPlatform(restore, "POST", "/x", { cookie: sessB.raw, body: {}, params, headers: { cookie: cookieB } });
    assert.equal(replay.status, 403);
    assert.equal(replay.json.error, "mfa_step_up_required");
  });

  it("the step-up endpoint needs a session (no cookie, no proof) and the proof is not issued on a bad code", async () => {
    const stepUp = await import("../../app/api/platform/mfa/step-up/route");
    jar.platform = undefined;
    const anon = await callPlatform(stepUp, "POST", "/api/platform/mfa/step-up", { body: { token: "123456" } });
    assert.equal(anon.status, 401);
    jar.platform = sessA.raw;
    const bad = await callPlatform(stepUp, "POST", "/api/platform/mfa/step-up", { cookie: sessA.raw, body: { token: "000000" } });
    assert.ok([400, 429].includes(bad.status));
    assert.equal(bad.res.headers.get("set-cookie"), null);
  });
});
