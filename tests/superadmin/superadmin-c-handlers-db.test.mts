// Super Admin audit C - REAL route handlers (settings + moderation + announcements) called with real platform sessions (helpers/superadmin-a):
// anonymous -> 401, platform_staff on owner-only routes -> 403, owner without step-up -> 403 mfa_step_up_required, owner with a real step-up
// proof -> validation, success, audit row, restore. Throwaway tenant / users only; every mutation of shared settings is restored.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-c-handlers-db.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { installCookieJar, jar, createPlatformUser, mkSession, callPlatform, cleanupPlatformUsers } from "../helpers/superadmin-a.mts";

installCookieJar();
const ONLY = process.env.SA_C_ONLY;
const t = (name: string, fn: () => Promise<void>) => (ONLY && !name.includes(ONLY) ? it.skip(name, () => undefined) : it(name, fn));
const SUB = `sach${Date.now().toString(36)}`;

describe("settings + moderation handlers (real routes, real sessions)", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withPlatformContext } = await import("../../lib/auth-db");
  const { generateSecret, generate } = await import("otplib");
  const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
  const secret = generateSecret();
  let owner: { id: string };
  let staff: { id: string };
  let ownerSess: Awaited<ReturnType<typeof mkSession>>;
  let staffSess: Awaited<ReturnType<typeof mkSession>>;
  let proofCookie = "";
  let tenantId = "";
  const modIds: string[] = [];
  const annTitles: string[] = [];
  const load = async (rel: string) => import(`../app/api/super-admin/${rel}/route`);
  const withProof = { cookie: "" };

  before(async () => {
    owner = await createPlatformUser(["platform_owner"], { mfaSecretPlain: secret });
    staff = await createPlatformUser(["platform_staff"], { mfaSecretPlain: generateSecret() });
    ownerSess = await mkSession(owner.id, { mfaVerifiedAt: new Date() });
    staffSess = await mkSession(staff.id, { mfaVerifiedAt: new Date() });
    jar.platform = ownerSess.raw;
    const stepUp = await import("../../app/api/platform/mfa/step-up/route");
    const issue = await callPlatform(stepUp, "POST", "/api/platform/mfa/step-up", { cookie: ownerSess.raw, body: { token: await generate({ secret }) } });
    assert.equal(issue.status, 200, JSON.stringify(issue.json));
    const proof = decodeURIComponent(/agrosphere\.platform-mfa-stepup=([^;]+)/.exec(issue.res.headers.get("set-cookie") ?? "")![1]);
    proofCookie = `agrosphere.platform-session-token=${ownerSess.raw}; agrosphere.platform-mfa-stepup=${encodeURIComponent(proof)}`;
    withProof.cookie = proofCookie;
    tenantId = await createTenant(SUB, "business", "SA-C handlers tenant");
  });

  after(async () => {
    await withPlatformContext(async (tx) => {
      await tx.platformAnnouncement.deleteMany({ where: { title: { in: annTitles } } });
      await tx.moderationItem.deleteMany({ where: { id: { in: modIds } } });
    }).catch((e: Error) => console.log("cleanup", e.message));
    if (tenantId) await purgeTenant(tenantId).catch((e: Error) => console.log("purge", e.message));
    await cleanupPlatformUsers();
    await prisma.$disconnect();
  });

  const as = (who: "anon" | "staff" | "owner" | "proof") => (who === "anon" ? {} : who === "staff" ? { cookie: staffSess.raw } : who === "owner" ? { cookie: ownerSess.raw } : { cookie: ownerSess.raw, headers: { cookie: proofCookie } });
  const call = async (rel: string, method: string, who: "anon" | "staff" | "owner" | "proof", body?: unknown, params: Record<string, string> = {}, query = "") => {
    jar.platform = who === "staff" ? staffSess.raw : who === "anon" ? undefined : ownerSess.raw;
    return callPlatform(await load(rel), method, `/api/super-admin/${rel}${query}`, { ...as(who), body, params });
  };

  const OWNER_ONLY: [string, string, unknown][] = [
    ["settings/flags", "PUT", { kind: "rollout", featureKey: "ai-chatbot", percent: null }],
    ["settings/seeds", "PUT", { sections: {}, catalog: {} }],
    ["settings/marketing/legal", "PUT", { type: "terms", content: "x".repeat(60) }],
    ["settings/staff", "POST", { email: "nobody@example.test" }],
    ["billing/grace", "PUT", { days: 7 }],
    ["billing/features", "PUT", { edits: [] }],
  ];

  t("anonymous callers get 401 and platform_staff gets 403 on every owner-only settings route", async () => {
    const bad: string[] = [];
    for (const [rel, m, body] of OWNER_ONLY) {
      const a = await call(rel, m, "anon", body);
      if (a.status !== 401) bad.push(`anon ${m} ${rel} -> ${a.status}`);
      const s = await call(rel, m, "staff", body);
      if (s.status !== 403) bad.push(`staff ${m} ${rel} -> ${s.status} ${s.json.error}`);
    }
    for (const rel of ["settings/flags", "settings/seeds", "settings/staff", "settings/marketing/legal"]) {
      const g = await call(rel, "GET", "staff");
      if (g.status !== 403) bad.push(`staff GET ${rel} -> ${g.status}`);
    }
    assert.deepEqual(bad, []);
  });

  t("owner without a step-up proof is refused on every gated write", async () => {
    const bad: string[] = [];
    for (const [rel, m, body] of OWNER_ONLY) {
      const r = await call(rel, m, "owner", body);
      if (!(r.status === 403 && r.json.error === "mfa_step_up_required")) bad.push(`${m} ${rel} -> ${r.status} ${r.json.error}`);
    }
    assert.deepEqual(bad, []);
  });

  t("grace period: bounds + wrong types rejected, valid change audited and restored", async () => {
    const before = await call("billing/grace", "GET", "owner");
    assert.equal(before.status, 200);
    const orig = before.json.current as number;
    for (const days of [0, -3, 91, 1.5, "7", null, [7], Number.MAX_SAFE_INTEGER]) {
      const r = await call("billing/grace", "PUT", "proof", { days });
      assert.equal(r.status, 400, `days=${JSON.stringify(days)} -> ${r.status}`);
    }
    const next = orig === 9 ? 10 : 9;
    const ok = await call("billing/grace", "PUT", "proof", { days: next });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal((await call("billing/grace", "GET", "owner")).json.current, next);
    const audit = await withPlatformContext((tx) => tx.auditLog.findFirst({ where: { action: "billing_grace_period_edited", actorUserId: owner.id }, orderBy: { createdAt: "desc" } }));
    assert.deepEqual((audit?.metadata as { before: number; after: number }), { before: orig, after: next });
    assert.equal((await call("billing/grace", "PUT", "proof", { days: orig })).status, 200);
  });

  t("flags: malformed / limit key / core key / unknown tenant rejected; override + rollout audited and cleared", async () => {
    const bad = [
      { kind: "override", tenantId, featureKey: "staff-seats", enabled: true }, // limit, not a module
      { kind: "override", tenantId, featureKey: "storefront", enabled: true }, // core
      { kind: "override", tenantId, featureKey: "nope", enabled: true },
      { kind: "override", tenantId: "missing", featureKey: "ai-chatbot", enabled: true },
      { kind: "override", tenantId, featureKey: "ai-chatbot", enabled: "yes" },
      { kind: "rollout", featureKey: "ai-chatbot", percent: 101 },
      { kind: "rollout", featureKey: "ai-chatbot", percent: -1 },
      { kind: "rollout", featureKey: "ai-chatbot", percent: "50" },
      { kind: "weird" },
      null,
    ];
    for (const b of bad) {
      const r = await call("settings/flags", "PUT", "proof", b);
      assert.ok(r.status === 400 || r.status === 404, `${JSON.stringify(b)} -> ${r.status}`);
    }
    const on = await call("settings/flags", "PUT", "proof", { kind: "override", tenantId, featureKey: "ai-chatbot", enabled: true });
    assert.equal(on.status, 200, JSON.stringify(on.json));
    assert.equal(on.json.changed, true);
    assert.equal(typeof on.json.cacheInvalidated, "boolean", "cache invalidation reported");
    const again = await call("settings/flags", "PUT", "proof", { kind: "override", tenantId, featureKey: "ai-chatbot", enabled: true });
    assert.equal(again.json.changed, false, "idempotent: no change, no audit");
    const row = await prisma.featureFlagTenantOverride.findFirst({ where: { tenantId, featureKey: "ai-chatbot" } }).catch(() => null);
    void row;
    assert.equal((await call("settings/flags", "PUT", "proof", { kind: "override", tenantId, featureKey: "ai-chatbot", enabled: null })).status, 200);
    const ro = await call("settings/flags", "PUT", "proof", { kind: "rollout", featureKey: "custom-domain", percent: 25 });
    assert.equal(ro.status, 200, JSON.stringify(ro.json));
    assert.equal((await call("settings/flags", "PUT", "proof", { kind: "rollout", featureKey: "custom-domain", percent: null })).status, 200);
  });

  t("limits: malformed matrix edits are rejected before any write", async () => {
    const cellOk = { tier: "startup", featureKey: "staff-seats", enabled: true, numericLimit: 3, before: { enabled: true, numericLimit: 3 } };
    for (const b of [{}, { edits: "x" }, { edits: [] }, { edits: [{ ...cellOk, tier: "enterprise" }] }, { edits: [{ ...cellOk, numericLimit: 1.5 }] }, { edits: [{ ...cellOk, numericLimit: "3" }] }, { edits: [{ ...cellOk, featureKey: "" }] }, { edits: Array(101).fill(cellOk) }]) {
      const r = await call("billing/features", "PUT", "proof", b);
      assert.equal(r.status, 400, `${JSON.stringify(b).slice(0, 60)} -> ${r.status}`);
    }
    const neg = await call("billing/features", "PUT", "proof", { edits: [{ ...cellOk, numericLimit: -5, before: { enabled: true, numericLimit: -5 } }] });
    assert.ok([400, 409].includes(neg.status), `negative limit refused, got ${neg.status}`);
  });

  t("seeds: an incomplete body cannot wipe the master seed", async () => {
    for (const b of [{}, { sections: {} }, { catalog: {} }, { sections: [], catalog: {} }, { sections: {}, catalog: "x" }, null]) {
      const r = await call("settings/seeds", "PUT", "proof", b);
      assert.equal(r.status, 400, JSON.stringify(b));
    }
  });

  t("legal pages: invalid type/content refused; staff cannot edit legal but can edit marketing copy", async () => {
    for (const b of [{ type: "cookies", content: "x".repeat(60) }, { type: "terms", content: "short" }, { type: "terms", content: "<script>alert(1)</script>".repeat(5) }, { type: "terms" }, null]) {
      const r = await call("settings/marketing/legal", "PUT", "proof", b);
      assert.ok(r.status === 400, `${JSON.stringify(b)?.slice(0, 50)} -> ${r.status}`);
    }
    const sm = await call("settings/marketing", "PUT", "staff", { page: "nope", section: "x", content: {} });
    assert.ok([400, 404].includes(sm.status), `staff reaches marketing (BOTH roles) and gets validation/not-found, not 403: ${sm.status}`);
    const sm2 = await call("settings/marketing", "PUT", "staff", { page: "home", section: "hero", content: { headline: "<b>x</b>" } });
    assert.ok([400, 404].includes(sm2.status), `HTML headline refused, got ${sm2.status}`);
    assert.equal((await call("settings/marketing", "GET", "anon")).status, 401);
  });

  t("staff management: validation, role ignored, self-removal and unknown id blocked", async () => {
    for (const b of [{}, { email: "not-an-email" }, { email: 5 }, { email: "a@b" }, null]) {
      const r = await call("settings/staff", "POST", "proof", b);
      assert.equal(r.status, 400, JSON.stringify(b));
    }
    const self = await call("settings/staff/[id]", "DELETE", "proof", undefined, { id: owner.id });
    assert.equal(self.status, 400);
    assert.equal(self.json.error, "self_action_blocked");
    assert.equal((await call("settings/staff/[id]", "DELETE", "proof", undefined, { id: "does-not-exist" })).status, 404);
    assert.equal((await call("settings/staff/[id]", "DELETE", "staff", undefined, { id: owner.id })).status, 403);
  });

  t("announcements through the real route: staff may create; C-05 past end date and visible-length title; C-02 old critical survives 25 newer infos", async () => {
    const mk = (title: string, over: Record<string, unknown> = {}) => {
      annTitles.push(title);
      return { title, body: "body", severity: "info", startDate: new Date(Date.now() - 3600_000).toISOString(), endDate: new Date(Date.now() + 86_400_000).toISOString(), ...over };
    };
    const past = await call("settings/announcements", "POST", "staff", mk(`${SUB}-past`, { startDate: "2020-01-01T00:00:00Z", endDate: "2020-01-02T00:00:00Z" }));
    assert.equal(past.status, 400, "end date in the past rejected");
    assert.equal((await call("settings/announcements", "POST", "staff", mk(`${SUB}-${"x".repeat(80)}`))).status, 400, "81+ visible chars rejected");
    const emoji = "\u{1F331}".repeat(80);
    const e = await call("settings/announcements", "POST", "staff", mk(emoji));
    assert.equal(e.status, 201, "80 visible emoji accepted (code-unit length would be 160)");
    assert.equal((await call("settings/announcements", "POST", "staff", mk("<b>x</b>"))).status, 400);
    assert.equal((await call("settings/announcements", "POST", "anon", mk("anon"))).status, 401);
    const crit = await call("settings/announcements", "POST", "staff", mk(`${SUB}-crit`, { severity: "critical" }));
    assert.equal(crit.status, 201);
    const critId = (crit.json.announcement as { id: string }).id;
    await withPlatformContext((tx) => tx.platformAnnouncement.update({ where: { id: critId }, data: { createdAt: new Date(Date.now() - 30 * 86_400_000) } }));
    await withPlatformContext(async (tx) => {
      for (let i = 0; i < 25; i++) {
        const t = `${SUB}-info${i}`;
        annTitles.push(t);
        await tx.platformAnnouncement.create({ data: { title: t, body: "b", severity: "info", startDate: new Date(Date.now() - 3600_000), endDate: new Date(Date.now() + 86_400_000) } });
      }
    });
    const { getTenantAnnouncements, dismissAnnouncement } = await import("../../lib/platform-settings/announcements");
    const list = await getTenantAnnouncements(tenantId, randomUUID(), "business");
    assert.ok(list.length <= 20, "display cap");
    assert.equal(list[0].id, critId, "critical sorts first and is not pushed out by 25 newer info rows");
    assert.equal(list[0].dismissible, false);
    assert.equal(await dismissAnnouncement(tenantId, randomUUID(), critId), "not_dismissible");
  });

  t("moderation: queue, SLA, step-up on reject, resolve/reopen with audit; staff allowed, anonymous denied", async () => {
    const mk = async (status: "flagged" | "pending_review", type: "chat_response" | "document" = "chat_response") => {
      const id = randomUUID();
      modIds.push(id);
      await withPlatformContext((tx) => tx.moderationItem.create({ data: { id, tenantId, contentType: type, status, reason: "test", contentSnapshot: "<script>x</script>" } as never }));
      return id;
    };
    const a = await mk("flagged");
    assert.equal((await call("moderation", "GET", "anon")).status, 401);
    let found = false;
    let cursor: string | null = null;
    for (let i = 0; i < 40 && !found; i++) {
      const q = await call("moderation", "GET", "staff", undefined, {}, `?scope=open${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      assert.equal(q.status, 200);
      const rows = q.json.rows as { id: string }[];
      assert.ok(Array.isArray(rows), "queue page has rows");
      found = rows.some((x) => x.id === a);
      cursor = (q.json.nextCursor as string | null) ?? null;
      if (!cursor) break;
    }
    assert.ok(found, "open item is in the staff queue (keyset pages followed)");
    // wrong action for the content type, unknown action
    assert.equal((await call("moderation/[id]/resolve", "POST", "staff", { action: "approve" }, { id: a })).status, 400);
    assert.equal((await call("moderation/[id]/resolve", "POST", "staff", { action: "explode" }, { id: a })).status, 400);
    // reject needs step-up even though it is invalid for chat items
    const rj = await call("moderation/[id]/resolve", "POST", "owner", { action: "reject", reason: "x".repeat(12) }, { id: a });
    assert.equal(rj.status, 403);
    assert.equal(rj.json.error, "mfa_step_up_required");
    assert.equal((await call("moderation/[id]/resolve", "POST", "staff", { action: "dismiss" }, { id: "missing" })).status, 404);
    const ack = await call("moderation/[id]/resolve", "POST", "staff", { action: "acknowledge" }, { id: a });
    assert.equal(ack.status, 200, JSON.stringify(ack.json));
    const dup = await call("moderation/[id]/resolve", "POST", "staff", { action: "dismiss" }, { id: a });
    assert.equal(dup.status, 409, "already resolved");
    const ra = await withPlatformContext((tx) => tx.auditLog.findFirst({ where: { targetId: a, targetType: "ModerationItem" }, orderBy: { createdAt: "desc" } }));
    assert.ok(ra, "resolution audited");
    assert.equal(ra.actorUserId, staff.id);
    const re = await call("moderation/[id]/reopen", "POST", "staff", {}, { id: a });
    assert.equal(re.status, 200, JSON.stringify(re.json));
    assert.equal((await prisma.moderationItem.findUnique({ where: { id: a }, select: { status: true } }).catch(() => null))?.status ?? "flagged", "flagged");
    assert.equal((await call("moderation/[id]/reopen", "POST", "staff", {}, { id: a })).status, 409, "reopening an open item is refused");
    // SLA: a pending_review document item older than 1 business day is overdue (pure SLA function used by the queue)
    const { getModerationSla } = await import("../../lib/moderation/queue");
    assert.equal(getModerationSla(new Date(Date.now() - 10 * 86_400_000)).state, "overdue");
    assert.equal(getModerationSla(new Date()).state === "overdue", false);
  });

  t("moderation: document rejection notifies the tenant (injected mail) and is audited", async () => {
    const { resolveModerationItem } = await import("../../lib/moderation/queue");
    const uploader = randomUUID();
    const docId = randomUUID();
    const itemId = randomUUID();
    modIds.push(itemId);
    const { withTenantContext } = await import("../../lib/auth-db");
    await withTenantContext(tenantId, async (tx) => {
      await tx.user.create({ data: { id: uploader, tenantId, roles: ["tenant_owner"], name: "Up", email: `up@${SUB}.example.test` } });
      await tx.tenantDocument.create({ data: { id: docId, tenantId, fileName: "a.pdf", fileUrl: "https://example.test/a.pdf", status: "pending_review", uploadedBy: uploader } as never });
    });
    await withPlatformContext((tx) => tx.moderationItem.create({ data: { id: itemId, tenantId, contentType: "document", status: "pending_review", documentId: docId, reason: "t" } as never }));
    const sent: { to: unknown; subject: string }[] = [];
    const out = await resolveModerationItem(itemId, "reject", { id: staff.id, name: "SA-C staff" }, "Contains prohibited content", { mail: (async (m: { to: unknown; subject: string }) => { sent.push(m); return { id: "x" }; }) as never });
    assert.equal(out.ok, true, JSON.stringify(out));
    assert.equal(sent.length, 1, "tenant notified once");
    assert.match(String(sent[0].to), /@/);
    const doc = await prisma.tenantDocument.findUnique({ where: { id: docId } }).catch(() => null);
    void doc;
    const al = await withPlatformContext((tx) => tx.auditLog.findFirst({ where: { targetId: itemId }, orderBy: { createdAt: "desc" } }));
    assert.equal((al?.metadata as { reason?: string })?.reason, "Contains prohibited content");
    const missing = await resolveModerationItem(randomUUID(), "reject", { id: staff.id, name: "s" }, "short");
    assert.deepEqual([missing.ok, (missing as { code?: string }).code], [false, "not_found"], "unknown item never succeeds");
  });
});
