// Audit B task 4 (simulated, safe on the shared DB): (A) Neon connection reset injected at the END of a platform transaction (all writes executed,
// then the connection "dies" before commit) for suspend / delete / restore / approve / regulatory: the transaction must roll back with NO partial
// state (no status change, no audit row, no owner user). (B) jobs "killed" mid-step then retried: no double effects.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-b-fault-resilience-db.test.mts
import { installCookieJar, jar, createPlatformUser, mkSession, callPlatform, cleanupPlatformUsers } from "../helpers/superadmin-a.mts";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

installCookieJar();
const run = Date.now().toString(36);
const { prisma } = await import("../../lib/prisma");
const { withPlatformContext, withTenantContext } = await import("../../lib/auth-db");
const { issueStepUpToken } = await import("../../lib/guards/require-recent-mfa");
const { hashSessionToken } = await import("../../lib/auth/session-token");
const { generateSecret } = await import("otplib");
const { inngest } = await import("../../lib/inngest/client");
(inngest as { send: unknown }).send = async () => ({ ids: [] });
const suspend = await import("../../app/api/super-admin/tenants/[id]/suspend/route");
const del = await import("../../app/api/super-admin/tenants/[id]/delete/route");
const restore = await import("../../app/api/super-admin/tenants/[id]/restore/route");
const approve = await import("../../app/api/super-admin/tenants/[id]/approve/route");
const regulatory = await import("../../app/api/super-admin/tenants/[id]/regulatory/route");
const L = await import("../../lib/customer-export-links");
const { runOnboardingSequence } = await import("../../lib/onboarding-sequence");
const { runPriceReconcile } = await import("../../lib/billing/price-reconcile");

let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };
const owner = await createPlatformUser(["platform_owner"], { mfaSecretPlain: generateSecret() });
const raw = (await mkSession(owner.id, { mfaVerifiedAt: new Date() })).raw;
jar.platform = raw;
const cookie = `agrosphere.platform-session-token=${raw}; agrosphere.platform-mfa-stepup=${encodeURIComponent(issueStepUpToken(owner.id, hashSessionToken(raw)))}`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const go = (mod: any, id: string, body: unknown = {}) => callPlatform(mod, "POST", "/x", { cookie: raw, body, params: { id }, headers: { cookie } });

// ---- Neon reset injection: run the real transaction body, then fail like a dropped connection before COMMIT.
let inject = false;
const orig = prisma.$transaction.bind(prisma);
// Only transactions that WROTE an audit row (every lifecycle mutation does, in the same tx) are "reset"; session/auth reads are untouched.
(prisma as unknown as { $transaction: unknown }).$transaction = (fn: unknown, ...rest: unknown[]) => {
  if (typeof fn !== "function" || !inject) return (orig as (...a: unknown[]) => unknown)(fn, ...rest);
  return (orig as (...a: unknown[]) => unknown)(async (tx: Record<string, unknown>) => {
    let wrote = false;
    const proxy = new Proxy(tx, {
      get(t, k) {
        if (k === "auditLog") return new Proxy(t.auditLog as Record<string, unknown>, { get: (a, m) => (m === "create" ? (...x: unknown[]) => { wrote = true; return (a.create as (...y: unknown[]) => unknown)(...x); } : a[m as string]) });
        return t[k as string];
      },
    });
    const out = await (fn as (t: unknown) => Promise<unknown>)(proxy);
    if (wrote) throw Object.assign(new Error("terminating connection due to administrator command (injected Neon reset)"), { code: "57P01" });
    return out;
  }, ...rest);
};

const ids: string[] = [];
const mk = async (tag: string, data: Record<string, unknown> = {}) => {
  const sub = `sabf-${tag}-${run}`;
  const id = await createTenant(sub, "standard", `sabf ${tag}`);
  ids.push(id);
  if (Object.keys(data).length) await prisma.tenant.update({ where: { id }, data: data as never });
  return { id, sub };
};
const auditN = (id: string, action: string) => withPlatformContext((tx) => tx.auditLog.count({ where: { targetId: id, action } }));
const st = (id: string) => prisma.tenant.findUniqueOrThrow({ where: { id }, select: { status: true, deletedAt: true, subdomainRetired: true, regulatoryReviewStatus: true, suspensionReason: true } });
const origErr = console.error;
try {
  console.error = () => undefined;
  // ---------- A. connection reset before commit
  const a = await mk("a");
  inject = true;
  let r = await go(suspend, a.id, { reason: "policy_violation" });
  inject = false;
  check("suspend: reset before commit -> 5xx, tenant still active, no audit row", r.status >= 500 && (await st(a.id)).status === "active" && (await auditN(a.id, "tenant_suspended")) === 0, `status ${r.status}`);
  r = await go(suspend, a.id, { reason: "policy_violation" });
  check("suspend: a clean retry then succeeds exactly once", r.status === 200 && (await auditN(a.id, "tenant_suspended")) === 1);

  const d = await mk("d");
  inject = true;
  r = await go(del, d.id, { reason: "test deletion", confirmSubdomain: d.sub });
  inject = false;
  const ds = await st(d.id);
  check("delete: reset before commit -> 5xx, NOT deleted, subdomain NOT retired, no audit", r.status >= 500 && ds.deletedAt === null && !ds.subdomainRetired && (await auditN(d.id, "tenant_deleted")) === 0, `status ${r.status}`);
  r = await go(del, d.id, { reason: "test deletion", confirmSubdomain: d.sub });
  check("delete: retry succeeds once", r.status === 200 && (await auditN(d.id, "tenant_deleted")) === 1);

  inject = true;
  r = await go(restore, d.id);
  inject = false;
  const rs = await st(d.id);
  check("restore: reset before commit -> still deleted + retired, no restore audit", rs.deletedAt !== null && rs.subdomainRetired && (await auditN(d.id, "tenant_restored")) === 0, `status ${r.status}`);

  const p = await mk("p", { status: "pending", pendingSince: new Date(), ownerName: "O", ownerEmail: `o@sabf-p-${run}.example.test` });
  inject = true;
  r = await go(approve, p.id, { checklist: { trademark: true, registry: true, regulatory: true }, registryEvidence: "test" });
  inject = false;
  const users = await withTenantContext(p.id, (tx) => tx.user.count({ where: { tenantId: p.id } }));
  check("approve: reset before commit -> still pending, NO owner user, no approval audit", r.status >= 400 && (await st(p.id)).status === "pending" && users === 0 && (await auditN(p.id, "tenant_approved")) === 0, `status ${r.status}`);

  const g = await mk("g", { regulatoryReviewStatus: "pending" });
  inject = true;
  r = await go(regulatory, g.id, { action: "clear", note: "docs verified" });
  inject = false;
  check("regulatory clear: reset before commit -> still pending, no audit", (await st(g.id)).regulatoryReviewStatus === "pending" && (await auditN(g.id, "tenant_regulatory_cleared")) === 0, `status ${r.status}`);

  // ---------- B. jobs killed mid-step, then retried
  // B1 onboarding: email goes out, process dies before the once-only marker is written -> the retry re-sends with the SAME idempotency key
  const o = await mk("o", { ownerEmail: `own@sabf-o-${run}.example.test` });
  await withPlatformContext((tx) => tx.auditLog.create({ data: { actorUserId: null, actorNameSnapshot: "t", tenantId: null, action: "tenant_approved", targetType: "Tenant", targetId: o.id, metadata: {} } }));
  const keys: string[] = [];
  const clock = () => new Date(Date.now() + 3.5 * 86_400_000);
  await runOnboardingSequence({ only: (x) => x.id === o.id, now: clock, send: (async (m: { idempotencyKey?: string }) => { keys.push(m.idempotencyKey ?? ""); }) as never } as never).catch(() => undefined);
  // simulate "marker lost" by deleting nothing (append-only): instead assert the key is deterministic so a replay is deduped by Resend
  await runOnboardingSequence({ only: (x: string) => x === o.id, now: clock, send: (async (m: { idempotencyKey?: string }) => { keys.push(m.idempotencyKey ?? ""); }) as never });
  check("onboarding: first run sends once with a deterministic key; replay sends nothing more (marker)", keys.length === 1 && keys[0] === `onboarding:${o.id}:1`, keys.join(","));

  // B2 export link: killed between prepare and deliver -> re-prepare rotates the token (old dead), delivery happens once
  const cu = `sabf_cu_${run}`;
  await withTenantContext(o.id, (tx) => tx.user.create({ data: { id: cu, tenantId: o.id, roles: ["customer"], name: "C", email: `${cu}@example.test`, passwordHash: "x" } }));
  const exp = L.exportExpiry(new Date(Date.now() + 86_400_000));
  const p1 = (await L.prepareExportLink(o.id, cu, exp))!; // "crash" here
  const p2 = (await L.prepareExportLink(o.id, cu, exp))!; // retried step
  const sends: string[] = [];
  const dres = await L.deliverExportLink(p2.id, p2.rawToken, { customerEmail: `${cu}@example.test`, customerName: "C", tenantName: "T", deletionDate: null }, (async (m: { exportUrl?: string }) => { sends.push(m.exportUrl ?? ""); }) as never);
  const again = await L.prepareExportLink(o.id, cu, exp);
  check("export link: crash after prepare, retry rotates token, ONE row, one delivery, replay is a no-op", p1.id === p2.id && p1.rawToken !== p2.rawToken && dres === "sent" && sends.length === 1 && again === null);
  const dup = await withPlatformContext((tx) => tx.customerExportLink.count({ where: { tenantId: o.id } }));
  check("export link: still exactly one row for the customer", dup === 1);

  // B3 price reconcile: killed on first run (Stripe timeout), second run converges to the same amount; third run is the same call (idempotent)
  const sub = `sub_sabf_${run}`;
  await prisma.tenant.update({ where: { id: o.id }, data: { stripeSubscriptionId: sub } });
  const seen: number[] = [];
  const mine = (id: string) => id === sub;
  await runPriceReconcile({ now: () => new Date(), updatePrice: async (id, m) => { if (mine(id)) { seen.push(m); throw new Error("stripe timeout"); } } });
  await runPriceReconcile({ now: () => new Date(), updatePrice: async (id, m) => { if (mine(id)) seen.push(m); } });
  await runPriceReconcile({ now: () => new Date(), updatePrice: async (id, m) => { if (mine(id)) seen.push(m); } });
  check("price reconcile: killed run then retries converge to one target amount", seen.length === 3 && new Set(seen).size === 1, seen.join(","));
} finally {
  console.error = origErr;
  inject = false;
  (prisma as unknown as { $transaction: unknown }).$transaction = orig;
  await withPlatformContext((tx) => tx.customerExportLink.deleteMany({ where: { tenantId: { in: ids } } })).catch(() => undefined);
  for (const id of ids) await purgeTenant(id).catch(() => undefined);
  await cleanupPlatformUsers();
  await prisma.$disconnect();
}
if (failed) { console.error(`${failed} FAILED`); process.exit(1); }
console.log("all passed");
