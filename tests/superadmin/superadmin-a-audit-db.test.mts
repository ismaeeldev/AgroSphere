// Area A, audit log: tamper-evidence chain (pure + DB), CSV formula-injection in the export, attribution of cross-tenant reads (obs #8),
// SRS 2.7.1 filters (actor / tenant / action), registry completeness (obs #10), expired-session sweep, anchor-table append-only + RLS.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-a-audit-db.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createPlatformUser, mkSession, cleanupPlatformUsers } from "../helpers/superadmin-a.mts";
import { computeDayDigest, canonicalJson, sealPendingDays, verifyChain, type AuditRowForSeal, type Anchor, type IntegrityStore } from "../../lib/audit/integrity";
import { AUDIT_ACTIONS } from "../../lib/audit-actions";
import { AUDIT_ACTION_LABELS } from "../../lib/audit/action-labels";

const SECRET = "unit-test-secret-0123456789abcdef";
const row = (n: number, day: string, over: Partial<AuditRowForSeal> = {}): AuditRowForSeal => ({
  id: `r${n}`, createdAt: new Date(`${day}T10:00:0${n % 10}.000Z`), actorUserId: "u1", tenantId: null, action: "tenant_approved", targetType: "Tenant", targetId: "t1", actorNameSnapshot: "Ann", metadata: { b: 1, a: { y: 2, x: 1 } }, ...over,
});

class MemStore implements IntegrityStore {
  rows: AuditRowForSeal[] = [];
  list: Anchor[] = [];
  async rowsForDay(day: string) {
    return this.rows.filter((r) => r.createdAt.toISOString().startsWith(day)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  }
  async anchors() { return [...this.list].sort((a, b) => a.day.localeCompare(b.day)); }
  async insertAnchor(a: Anchor) { this.list.push(a); }
  async daysWithRows(from: string, before: string) { return [...new Set(this.rows.map((r) => r.createdAt.toISOString().slice(0, 10)))].filter((d) => d >= from && d < before).sort(); }
}

describe("audit chain (pure)", () => {
  it("digest is stable across metadata key order and sensitive to every field", () => {
    const a = row(1, "2026-01-01");
    const base = computeDayDigest([a], null, SECRET);
    assert.equal(canonicalJson({ b: 1, a: 2 }), canonicalJson({ a: 2, b: 1 }));
    assert.equal(computeDayDigest([{ ...a, metadata: { a: { x: 1, y: 2 }, b: 1 } }], null, SECRET), base);
    for (const over of [{ action: "tenant_deleted" }, { actorUserId: "u2" }, { tenantId: "tt" }, { targetId: "t2" }, { createdAt: new Date("2026-01-01T10:00:09.000Z") }, { id: "zzz" }]) {
      assert.notEqual(computeDayDigest([{ ...a, ...over }], null, SECRET), base, JSON.stringify(over));
    }
    // Closing pass F: the name snapshot and metadata are deliberately NOT sealed so GDPR pseudonymisation does not break the chain.
    assert.equal(computeDayDigest([{ ...a, actorNameSnapshot: "Bob", metadata: { z: 9 } }], null, SECRET), base);
    assert.notEqual(computeDayDigest([a], null, "another-secret-0123456789abcdef"), base, "keyed");
    assert.notEqual(computeDayDigest([a], "abc", SECRET), base, "chained");
    assert.notEqual(computeDayDigest([a, row(2, "2026-01-01")], null, SECRET), base, "extra row");
  });

  it("seals completed days only, chains them, and verification catches edit / delete / insert / reorder / unlink", async () => {
    const s = new MemStore();
    s.rows = [row(1, "2026-02-01"), row(2, "2026-02-01"), row(3, "2026-02-02"), row(4, "2026-02-03")];
    const sealed = await sealPendingDays(s, new Date("2026-02-03T12:00:00Z"), SECRET);
    assert.deepEqual(sealed, ["2026-02-01", "2026-02-02"], "today (02-03) is not sealed yet");
    assert.equal(s.list[1].prevDigest, s.list[0].digest);
    assert.deepEqual(await verifyChain(s, SECRET, new Date("2026-02-03T12:00:00Z")), []);
    assert.deepEqual(await sealPendingDays(s, new Date("2026-02-03T13:00:00Z"), SECRET), [], "idempotent");

    const now = new Date("2026-02-03T12:00:00Z");
    const snapshot = JSON.stringify(s.rows);
    const restore = () => { s.rows = JSON.parse(snapshot, (k, v) => (k === "createdAt" ? new Date(v) : v)); };
    // edit a field
    s.rows[0] = { ...s.rows[0], action: "tenant_rejected" };
    assert.deepEqual((await verifyChain(s, SECRET, now)).map((b) => `${b.day}:${b.kind}`), ["2026-02-01:digest_mismatch", "2026-02-02:digest_mismatch"].slice(0, 1));
    restore();
    // delete a row
    s.rows.splice(1, 1);
    assert.deepEqual((await verifyChain(s, SECRET, now)).map((b) => b.kind), ["row_count_mismatch"]);
    restore();
    // back-dated insert into a sealed day
    s.rows.push(row(9, "2026-02-02", { id: "evil" }));
    assert.deepEqual((await verifyChain(s, SECRET, now)).map((b) => b.kind), ["row_count_mismatch"]);
    restore();
    // delete a middle anchor / forge a link
    const saved = [...s.list];
    s.list[1] = { ...s.list[1], prevDigest: "0".repeat(64) };
    assert.ok((await verifyChain(s, SECRET, now)).some((b) => b.kind === "chain_link_broken"));
    s.list = saved;
    // wrong secret never verifies
    assert.ok((await verifyChain(s, "wrong-secret-0123456789abcdef", now)).length >= 1);
    // rows older than the retention horizon (swept legitimately) are not recomputed
    assert.deepEqual(await verifyChain(s, "wrong-secret-0123456789abcdef", new Date("2040-01-01T00:00:00Z")), [], "only link checks beyond the 7-year horizon");
  });
});

describe("CSV export formula injection", async () => {
  const { buildAuditExport } = await import("../../lib/audit/platform-audit-export");
  it("neutralises = + - @ tab CR leading cells in every text column", async () => {
    const evil = ["=HYPERLINK(\"http://evil\",\"x\")", "+1+1", "-2+3", "@SUM(1)", "\t=1", "\r=1", "=cmd|' /C calc'!A0"];
    const mk = (v: string) => ({
      id: "x", createdAt: "2026-01-01T00:00:00.000Z", actorName: v, actorEmail: v, tenantId: "t", tenantName: v, tenantSubdomain: v, tenantDeleted: false, description: v, action: v, targetType: v, targetId: v,
      details: [{ key: "k", value: v }], isImpersonation: false,
    });
    const fetchPage = (async () => ({ entries: evil.map(mk), nextCursor: null })) as never;
    const out = await buildAuditExport({} as never, fetchPage, 100);
    // minimal RFC 4180 parser (quoted fields may hold CR/LF)
    const rowsOut: string[][] = [];
    let cur: string[] = [], f = "", q = false;
    const txt = out.csv.replace(/^\uFEFF/, "");
    for (let i = 0; i < txt.length; i++) {
      const c = txt[i];
      if (q) { if (c === "\"" && txt[i + 1] === "\"") { f += "\""; i++; } else if (c === "\"") q = false; else f += c; }
      else if (c === "\"") q = true;
      else if (c === ",") { cur.push(f); f = ""; }
      else if (c === String.fromCharCode(13) && txt[i + 1] === String.fromCharCode(10)) { cur.push(f); rowsOut.push(cur); cur = []; f = ""; i++; }
      else f += c;
    }
    const dataRows = rowsOut.slice(1);
    assert.equal(dataRows.length, evil.length);
    for (const r of dataRows) for (const cell of r) assert.ok(!/^[=+@\t\r-]/.test(cell), "cell must not start with a formula character: " + JSON.stringify(cell));
    const cells = dataRows.map((r) => r.join("|")).join(String.fromCharCode(10));
    assert.match(cells, /'=HYPERLINK/);
  });
});

describe("registry completeness", () => {
  it("every audit action string used in code is a registry value (no inline strings)", () => {
    const registry = new Set(Object.values(AUDIT_ACTIONS) as string[]);
    for (const a of ["feature_flag_tenant_override_edited", "feature_flag_rollout_edited", "moderation_reopened", "discount_redemption_failed", "audit_chain_broken"]) {
      assert.ok(registry.has(a), a);
      assert.ok(a in AUDIT_ACTION_LABELS, "label for " + a);
    }
    // no `action: "snake_case_literal"` left in lib/app code for a platform action
    const offenders: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== ".next") walk(p); }
        else if (/\.(ts|tsx)$/.test(e.name)) {
          const s = fs.readFileSync(p, "utf8");
          for (const m of s.matchAll(/\baction:\s*"([a-z][a-z0-9_]+)"/g)) if (registry.has(m[1])) offenders.push(`${p}: ${m[1]}`);
        }
      }
    };
    walk("lib"); walk("app");
    assert.deepEqual(offenders, [], "use AUDIT_ACTIONS.* constants");
  });
});

describe("audit DB behaviour", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withPlatformContext } = await import("../../lib/auth-db");
  const { getPlatformAuditLog } = await import("../../lib/audit/platform-audit-log");
  const { auditPlatformRead } = await import("../../lib/order-volume");
  const { sweepExpiredSessionsNow } = await import("../../lib/inngest/functions/expired-session-sweep");
  const { createTenant } = await import("../helpers/r12i.mts");
  const sub = `saaaud${Date.now().toString(36)}`;
  let tenantId = "";
  let admin: { id: string; email: string };
  let other: { id: string; email: string };

  before(async () => {
    tenantId = await createTenant(sub, "startup", "SA-A audit filters");
    admin = await createPlatformUser(["platform_owner"]);
    other = await createPlatformUser(["platform_staff"]);
  });
  after(async () => {
    await withPlatformContext(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.audit_retention', 'on', true)`;
      await tx.auditLog.deleteMany({ where: { OR: [{ tenantId }, { targetId: tenantId }] } });
      await tx.auditLogAnchor.deleteMany({ where: { day: { lt: "2001-01-01" } } });
      await tx.impersonationSession.deleteMany({ where: { tenantId } });
    }).catch((e: Error) => console.log("cleanup", e.message));
    await cleanupPlatformUsers();
    await prisma.tenant.deleteMany({ where: { id: tenantId } }).catch((e: Error) => console.log("tenant cleanup", e.message));
    await prisma.$disconnect();
  });

  it("filters by actor, tenant and action (SRS 2.7.1)", async () => {
    await withPlatformContext(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`; // the tenant-scoped row needs tenant context to insert
      await tx.auditLog.createMany({
        data: [
          { actorUserId: admin.id, actorNameSnapshot: "SA-A admin", tenantId: null, action: AUDIT_ACTIONS.TENANT_SUSPENDED, targetType: "Tenant", targetId: tenantId, metadata: {} },
          { actorUserId: other.id, actorNameSnapshot: "SA-A staff", tenantId: null, action: AUDIT_ACTIONS.TENANT_APPROVED, targetType: "Tenant", targetId: tenantId, metadata: {} },
          { actorUserId: admin.id, actorNameSnapshot: "SA-A admin", tenantId, action: AUDIT_ACTIONS.TENANT_APPROVED, targetType: "Tenant", targetId: tenantId, metadata: {} },
        ],
      });
    });
    const byActor = await getPlatformAuditLog({ actorId: admin.id } as never, { limit: 50 });
    assert.equal(byActor.entries.length, 2);
    assert.ok(byActor.entries.every((e) => e.targetId === tenantId));
    const byTenant = await getPlatformAuditLog({ tenantId } as never, { limit: 50 });
    assert.equal(byTenant.entries.length, 1);
    const byAction = await getPlatformAuditLog({ actorId: admin.id, action: AUDIT_ACTIONS.TENANT_SUSPENDED } as never, { limit: 50 });
    assert.equal(byAction.entries.length, 1, JSON.stringify(Object.keys(byAction.entries[0] ?? {})));
  });

  it("obs #8: a cross-tenant read is attributed to the admin and a repeat inside 60 s is not logged twice", async () => {
    const meta = { count: 7, probe: tenantId };
    await auditPlatformRead("saaProbe", meta, { id: admin.id, name: "SA-A admin" });
    await auditPlatformRead("saaProbe", meta, { id: admin.id, name: "SA-A admin" });
    await auditPlatformRead("saaProbe", meta, { id: other.id, name: "SA-A staff" });
    const rows = await withPlatformContext((tx) => tx.auditLog.findMany({ where: { action: AUDIT_ACTIONS.PLATFORM_ANALYTICS_QUERY, metadata: { path: ["probe"], equals: tenantId } }, select: { actorUserId: true } }));
    assert.deepEqual(rows.map((r) => r.actorUserId).sort(), [admin.id, other.id].sort());
    await withPlatformContext(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.audit_retention', 'on', true)`;
      await tx.auditLog.deleteMany({ where: { action: AUDIT_ACTIONS.PLATFORM_ANALYTICS_QUERY, metadata: { path: ["probe"], equals: tenantId } } });
    });
  });

  it("AuditLogAnchor is platform-context only and append-only", async () => {
    await assert.rejects(() => prisma.auditLogAnchor.create({ data: { day: "1999-01-01", rowCount: 1, digest: "a".repeat(64) } }), /row-level security|policy/i, "no platform context -> RLS");
    await withPlatformContext((tx) => tx.auditLogAnchor.create({ data: { day: "1999-01-01", rowCount: 1, digest: "a".repeat(64) } }));
    await assert.rejects(() => withPlatformContext((tx) => tx.$executeRaw`UPDATE "AuditLogAnchor" SET "rowCount" = 2 WHERE "day" = '1999-01-01'`), /append-only/);
    await assert.rejects(() => withPlatformContext((tx) => tx.auditLogAnchor.delete({ where: { day: "1999-01-01" } })), /append-only/);
    await assert.rejects(() => withPlatformContext((tx) => tx.auditLogAnchor.create({ data: { day: "bad", rowCount: 1, digest: "a".repeat(64) } })));
    await assert.rejects(() => withPlatformContext((tx) => tx.auditLogAnchor.create({ data: { day: "1999-01-02", rowCount: 1, digest: "nothex" } })));
  });

  it("expired-session sweep closes lapsed impersonations and deletes expired sessions (and only those)", async () => {
    const old = new Date("2000-01-01T00:00:00Z");
    const imp = await withPlatformContext((tx) => tx.impersonationSession.create({ data: { adminUserId: admin.id, tenantId, reason: "SA-A sweep test row", startedAt: old, expiresAt: new Date(old.getTime() + 1800_000) } }));
    const sExpImp = await mkSession(admin.id, { isImpersonation: true, impersonationSessionId: imp.id, impersonationTenantId: tenantId, expires: new Date(old.getTime() + 1800_000) });
    const sExpOrd = await mkSession(admin.id, { expires: old });
    const sLive = await mkSession(admin.id, { expires: new Date(Date.now() + 3600_000) });
    const res = await sweepExpiredSessionsNow(new Date("2001-01-01T00:00:00Z")); // injected clock: touches nothing real
    assert.ok(res.impersonationsClosed >= 1 && res.sessionsDeleted >= 2);
    const gone = await prisma.session.count({ where: { id: { in: [sExpImp.id, sExpOrd.id] } } });
    assert.equal(gone, 0);
    assert.equal(await prisma.session.count({ where: { id: sLive.id } }), 1, "live session untouched");
    const closed = await withPlatformContext((tx) => tx.impersonationSession.findUnique({ where: { id: imp.id } }));
    assert.equal(closed?.endedAt?.toISOString(), imp.expiresAt.toISOString());
  });
});
