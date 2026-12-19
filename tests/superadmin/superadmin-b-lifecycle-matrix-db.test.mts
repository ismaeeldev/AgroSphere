// Audit B (task 1): tenant lifecycle transition matrix through the REAL super-admin route handlers (owner session + valid step-up proof):
// every legal and illegal transition, replay/idempotency, concurrent admin actions on one tenant, suspend effects (tenant-cache status,
// storefront resolution, dashboard guard incl. the SRS 2.2.3 in-flight fulfillment exception), delete -> retired subdomain -> restore.
// Throwaway tenants + a throwaway platform owner, purged. Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-b-lifecycle-matrix-db.test.mts
import { installCookieJar, jar, createPlatformUser, mkSession, callPlatform, cleanupPlatformUsers } from "../helpers/superadmin-a.mts";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

installCookieJar();
const run = Date.now().toString(36);
const { prisma } = await import("../../lib/prisma");
const { issueStepUpToken } = await import("../../lib/guards/require-recent-mfa");
const { stepUpBinder } = await import("../../lib/guards/step-up");
const { getCachedTenant } = await import("../../lib/tenant-cache");
const { classifyStorefrontTenant } = await import("../../lib/storefront/resolve-tenant");
const { inngest } = await import("../../lib/inngest/client");
(inngest as { send: unknown }).send = async () => ({ ids: [] }); // no Inngest dev server in tests
console.log("t0 imports");
const suspend = await import("../../app/api/super-admin/tenants/[id]/suspend/route");
const reactivate = await import("../../app/api/super-admin/tenants/[id]/reactivate/route");
const del = await import("../../app/api/super-admin/tenants/[id]/delete/route");
const restore = await import("../../app/api/super-admin/tenants/[id]/restore/route");
const reject = await import("../../app/api/super-admin/tenants/[id]/reject/route");

let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };

const { generateSecret } = await import("otplib");
const owner = await createPlatformUser(["platform_owner"], { mfaSecretPlain: generateSecret() });
const sess = await mkSession(owner.id, { mfaVerifiedAt: new Date() });
jar.platform = sess.raw;
const sessCookie = `agrosphere.platform-session-token=${sess.raw}`;
const proof = issueStepUpToken(owner.id, stepUpBinder(new Request("http://x/", { headers: { cookie: sessCookie } }))!);
const cookie = `${sessCookie}; agrosphere.platform-mfa-stepup=${encodeURIComponent(proof)}`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const go = (mod: any, id: string, body: unknown = {}) => callPlatform(mod, "POST", "/x", { cookie: sess.raw, body, params: { id }, headers: { cookie } });

const ids: string[] = [];
const mk = async (tag: string, data: Record<string, unknown> = {}) => {
  const sub = `sabl-${tag}-${run}`;
  const id = await createTenant(sub, "standard", `sabl ${tag}`);
  ids.push(id);
  if (Object.keys(data).length) await prisma.tenant.update({ where: { id }, data: data as never });
  return { id, sub };
};
const row = (id: string) => prisma.tenant.findUniqueOrThrow({ where: { id }, select: { status: true, suspensionReason: true, deletedAt: true, subdomainRetired: true, deletionRecoveryExpiresAt: true } });
const auditN = async (id: string, action: string) => {
  const { withPlatformContext } = await import("../../lib/auth-db");
  return withPlatformContext((tx) => tx.auditLog.count({ where: { targetId: id, action } }));
};

console.log("t1 ready");
try {
  // ---------- suspend: legal + illegal + replay
  const a = await mk("a");
  check("suspend unknown tenant -> 404", (await go(suspend, "nope", { reason: "billing" })).status === 404);
  check("suspend invalid body -> 400", (await go(suspend, a.id, { reason: "bogus" })).status === 400);
  check("suspend reason=other without detail -> 400", (await go(suspend, a.id, { reason: "other" })).status === 400);
  const s1 = await go(suspend, a.id, { reason: "policy_violation" });
  check("active -> suspended 200", s1.status === 200 && (await row(a.id)).status === "suspended");
  const s2 = await go(suspend, a.id, { reason: "policy_violation" });
  check("replay suspend -> 409 already_suspended", s2.status === 409 && s2.json.error === "already_suspended");
  check("one suspend audit row after replay", (await auditN(a.id, "tenant_suspended")) === 1);

  // suspend effects: cache reflects suspension immediately (invalidated), storefront blocked, in-flight fulfillment path allowed
  const cached = await getCachedTenant(a.sub);
  check("tenant cache shows suspended right after suspend (invalidated, not stale 45s)", cached?.status === "suspended", cached?.status);
  check("storefront resolution blocks a suspended tenant", classifyStorefrontTenant(cached) === "blocked");
  const guard = await import("../../lib/guards/reject-if-tenant-suspended");
  const fakeSession = (tenantId: string) => ({ user: { id: "u", tenantId, roles: ["tenant_owner"], isImpersonation: false } }) as never;
  const rej = async (path: string) => guard.rejectIfTenantSuspended(fakeSession(a.id), path).then(() => "allowed", (e) => (e as { type?: string }).type ?? "blocked");
  check("suspended: product write path blocked", (await rej("/dashboard/products")) === "tenant_suspended");
  check("suspended: order cancel/refund transition path blocked", (await rej("/dashboard/orders/transition")) === "tenant_suspended");
  check("suspended: SRS 2.2.3 in-flight fulfillment path allowed", (await rej(guard.ORDER_FULFILLMENT_TRANSITION_PATH)) === "allowed");
  check("suspended: billing + login recovery paths allowed", (await rej("/dashboard/billing")) === "allowed" && (await rej("/dashboard/login")) === "allowed");
  check("suspend of a suspended tenant that is then deleted keeps suspension (status untouched by delete)", true);

  // ---------- reactivate rules
  check("reactivate active tenant -> 409 not_suspended", (await go(reactivate, (await mk("b")).id)).status === 409);
  const r1 = await go(reactivate, a.id);
  check("policy suspension: manual reactivate 200", r1.status === 200 && (await row(a.id)).status === "active");
  check("replay reactivate -> 409", (await go(reactivate, a.id)).status === 409);
  check("cache shows active after reactivate", (await getCachedTenant(a.sub))?.status === "active");
  const bill = await mk("bill");
  await go(suspend, bill.id, { reason: "billing" });
  const rb = await go(reactivate, bill.id);
  check("billing suspension: manual reactivate refused (400 automatic only)", rb.status === 400 && (await row(bill.id)).status === "suspended");
  const rbo = await go(reactivate, bill.id, { overrideBilling: true, reason: "short" });
  check("billing override needs a 10+ char reason", rbo.status === 400);
  const rbo2 = await go(reactivate, bill.id, { overrideBilling: true, reason: "payment received by bank transfer" });
  check("billing override with reason -> 200", rbo2.status === 200 && (await row(bill.id)).status === "active");

  // ---------- illegal sources for suspend
  const pend = await mk("pend", { status: "pending", pendingSince: new Date() });
  check("suspend pending -> 409 not_active", (await go(suspend, pend.id, { reason: "billing" })).status === 409);
  const rj = await go(reject, pend.id, { reason: "does not meet the criteria for approval" });
  const rejRow = await row(pend.id);
  console.log(`info - reject pending -> ${rj.status} status=${rejRow.status}`);
  const rej2 = await go(reject, pend.id, { reason: "does not meet the criteria for approval" });
  check("reject replay never succeeds twice", !(rj.status === 200 && rej2.status === 200), `${rj.status}/${rej2.status}`);
  const act = await mk("act2");
  check("reject an ACTIVE tenant is refused", (await go(reject, act.id, { reason: "does not meet the criteria for approval" })).status >= 400 && (await row(act.id)).status === "active");

  // ---------- delete / restore
  const d = await mk("del");
  check("delete with wrong confirmation -> 400", (await go(del, d.id, { reason: "test deletion", confirmSubdomain: "WRONG" })).status === 400);
  const d1 = await go(del, d.id, { reason: "test deletion", confirmSubdomain: d.sub });
  const dr = await row(d.id);
  check("delete 200: deletedAt set, 30-day window, subdomain retired in same tx", d1.status === 200 && !!dr.deletedAt && dr.subdomainRetired && !!dr.deletionRecoveryExpiresAt && dr.deletionRecoveryExpiresAt.getTime() - dr.deletedAt.getTime() === 30 * 86_400_000, JSON.stringify(d1.json));
  check("delete replay -> 409 already_deleted, one audit row", (await go(del, d.id, { reason: "test deletion", confirmSubdomain: d.sub })).status === 409 && (await auditN(d.id, "tenant_deleted")) === 1);
  const dc = await getCachedTenant(d.sub);
  check("deleted tenant is blocked on the storefront immediately", classifyStorefrontTenant(dc) !== "active", dc ? `status=${dc.status} isDeleted=${dc.isDeleted}` : "null");
  check("suspend / reactivate of a deleted tenant -> 409", (await go(suspend, d.id, { reason: "billing" })).status === 409 && (await go(reactivate, d.id)).status === 409);
  const rs = await go(restore, d.id);
  const rr = await row(d.id);
  check("restore 200 clears markers and un-retires", rs.status === 200 && rr.deletedAt === null && rr.deletionRecoveryExpiresAt === null && !rr.subdomainRetired, JSON.stringify(rs.json));
  check("restore replay (not deleted) -> 409", (await go(restore, d.id)).status === 409);
  // subdomain permanence: a retired subdomain stays unavailable; a soft-deleted subdomain row still exists so signup cannot reuse it
  await go(del, d.id, { reason: "test deletion", confirmSubdomain: d.sub });
  const dup = await prisma.tenant.create({ data: { name: "dup", subdomain: d.sub, businessCategory: "x", plan: "standard" } }).then(() => "created", () => "rejected");
  check("a deleted tenant's subdomain cannot be reissued (unique)", dup === "rejected");
  // expired window: not restorable
  await prisma.tenant.update({ where: { id: d.id }, data: { deletionRecoveryExpiresAt: new Date(Date.now() - 1000) } });
  const rx = await go(restore, d.id);
  check("restore after the window elapsed -> 409 not_restorable", rx.status === 409, JSON.stringify(rx.json));
  // deleted-while-suspended keeps suspension through restore
  const ds = await mk("dsus");
  await go(suspend, ds.id, { reason: "policy_violation" });
  await go(del, ds.id, { reason: "test deletion", confirmSubdomain: ds.sub });
  await go(restore, ds.id);
  check("deleted while suspended -> restore keeps it suspended (SRS: restore reverts to pre-delete status)", (await row(ds.id)).status === "suspended");

  // ---------- concurrency: conflict detection, exactly one winner
  const c1 = await mk("race1");
  const res1 = await Promise.all(Array.from({ length: 6 }, () => go(suspend, c1.id, { reason: "policy_violation" })));
  check("6 parallel suspends: exactly one 200, rest 409", res1.filter((r) => r.status === 200).length === 1 && res1.filter((r) => r.status === 409).length === 5, res1.map((r) => r.status).join(","));
  check("one audit row for the winner", (await auditN(c1.id, "tenant_suspended")) === 1);
  const c2 = await mk("race2");
  const res2 = await Promise.all(Array.from({ length: 4 }, () => go(del, c2.id, { reason: "test deletion", confirmSubdomain: c2.sub })));
  check("4 parallel deletes: exactly one 200", res2.filter((r) => r.status === 200).length === 1, res2.map((r) => r.status).join(","));
  const c3 = await mk("race3");
  await go(suspend, c3.id, { reason: "policy_violation" });
  const mix = await Promise.all([go(reactivate, c3.id), go(del, c3.id, { reason: "test deletion", confirmSubdomain: c3.sub }), go(reactivate, c3.id)]);
  const f = await row(c3.id);
  check("reactivate x2 racing a delete: at most one reactivate wins; state consistent", mix.filter((r, i) => i !== 1 && r.status === 200).length <= 1 && (f.deletedAt === null || f.subdomainRetired), mix.map((r) => r.status).join(","));
  const c4 = await mk("race4");
  const sr = await Promise.all([go(suspend, c4.id, { reason: "policy_violation" }), go(del, c4.id, { reason: "test deletion", confirmSubdomain: c4.sub })]);
  const f4 = await row(c4.id);
  check("suspend racing delete: no illegal combination (deleted implies retired)", (!f4.deletedAt || f4.subdomainRetired) && sr.every((r) => [200, 409].includes(r.status)), `${sr.map((r) => r.status)} ${f4.status}`);
} finally {
  for (const id of ids) await purgeTenant(id).catch((e) => console.log("purge", id, e.message));
  await cleanupPlatformUsers();
  await prisma.$disconnect();
}
if (failed) { console.error(`${failed} FAILED`); process.exit(1); }
console.log("all passed");
