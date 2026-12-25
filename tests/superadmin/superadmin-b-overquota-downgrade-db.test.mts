// Audit B: over-quota downgrade (business -> startup) through the real admin update route with data ABOVE the new caps.
// Asserts: plan changes, the seat cap follows the plan (DB trigger), NOTHING is deleted (staff, products, categories retained),
// usage stays above the cap, and new invites are blocked by the cap. Throwaway tenant, purged.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-b-overquota-downgrade-db.test.mts
import { installCookieJar, jar, createPlatformUser, mkSession, callPlatform, cleanupPlatformUsers } from "../helpers/superadmin-a.mts";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

installCookieJar();
const run = Date.now().toString(36);
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { issueStepUpToken } = await import("../../lib/guards/require-recent-mfa");
const { hashSessionToken } = await import("../../lib/auth/session-token");
const { isUnderSeatCap } = await import("../../lib/staff-seats");
const { generateSecret } = await import("otplib");
const update = await import("../../app/api/super-admin/tenants/[id]/update/route");
let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };

const owner = await createPlatformUser(["platform_owner"], { mfaSecretPlain: generateSecret() });
const raw = (await mkSession(owner.id, { mfaVerifiedAt: new Date() })).raw;
jar.platform = raw;
const cookie = `agrosphere.platform-session-token=${raw}; agrosphere.platform-mfa-stepup=${encodeURIComponent(issueStepUpToken(owner.id, hashSessionToken(raw)))}`;
const T = await createTenant(`sab-dg-${run}`, "business", `sab dg ${run}`);
try {
  await withTenantContext(T, async (tx) => {
    for (let i = 0; i < 6; i++) await tx.user.create({ data: { id: `sabdg_${i}_${run}`, tenantId: T, roles: i === 0 ? ["tenant_owner"] : ["product_manager"], name: `s${i}`, email: `sabdg${i}_${run}@example.test`, passwordHash: "x" } });
    const cat = await tx.category.create({ data: { tenantId: T, name: `c${run}` } });
    for (let i = 0; i < 3; i++) await tx.product.create({ data: { tenantId: T, name: `p${i}`, description: "d", categoryId: cat.id, price: 5, currency: "USD", images: [], stock: 3, isActive: true } as never });
  });
  await prisma.tenant.update({ where: { id: T }, data: { staffSeatsUsed: 6 } });
  const before = await prisma.tenant.findUniqueOrThrow({ where: { id: T }, select: { staffSeatCap: true } });
  check("business has no seat cap (unlimited)", before.staffSeatCap === null);
  const refused = await callPlatform(update, "POST", "/x", { cookie: raw, body: { plan: "startup" }, params: { id: T }, headers: { cookie } });
  const still = await prisma.tenant.findUniqueOrThrow({ where: { id: T }, select: { plan: true } });
  check("without acknowledgement the over-quota downgrade is refused and lists the overage", refused.status >= 400 && refused.json.error === "downgrade_over_quota" && still.plan === "business", JSON.stringify(refused.json).slice(0, 120));
  const r = await callPlatform(update, "POST", "/x", { cookie: raw, body: { plan: "startup", acknowledgeOverQuota: true }, params: { id: T }, headers: { cookie } });
  check("downgrade accepted", r.status === 200, JSON.stringify(r.json));
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: T }, select: { plan: true, staffSeatCap: true, staffSeatsUsed: true, status: true } });
  check("plan is startup and the seat cap now applies (3)", t.plan === "startup" && t.staffSeatCap === 3, JSON.stringify(t));
  check("usage stays ABOVE the cap, nothing was trimmed", t.staffSeatsUsed === 6 && t.status === "active");
  const kept = await withTenantContext(T, async (tx) => ({ users: await tx.user.count({ where: { tenantId: T } }), products: await tx.product.count({ where: { tenantId: T } }), activeProducts: await tx.product.count({ where: { tenantId: T, isActive: true } }) }));
  check("all staff and products retained, none deactivated or deleted", kept.users === 6 && kept.products === 3 && kept.activeProducts === 3, JSON.stringify(kept));
  check("new invites are blocked while over the cap", !isUnderSeatCap(t.staffSeatsUsed, t.staffSeatCap));
  const back = await callPlatform(update, "POST", "/x", { cookie: raw, body: { plan: "business" }, params: { id: T }, headers: { cookie } });
  const t2 = await prisma.tenant.findUniqueOrThrow({ where: { id: T }, select: { staffSeatCap: true, staffSeatsUsed: true } });
  check("re-upgrade restores unlimited seats with all data intact", back.status === 200 && t2.staffSeatCap === null && t2.staffSeatsUsed === 6);
} finally {
  await purgeTenant(T);
  await cleanupPlatformUsers();
  await prisma.$disconnect();
}
if (failed) { console.error(`${failed} FAILED`); process.exit(1); }
console.log("all passed");
