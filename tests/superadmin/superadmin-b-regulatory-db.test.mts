// Audit B: SA-026 regulatory review workflow + SA-042 reserve tier, against the real DB with ONE throwaway tenant (purged).
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-b-regulatory-db.test.mts
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const run = Date.now().toString(36);
const sub = `sab-reg-${run}`;
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const reg = await import("../../lib/regulatory-review");
const { createProductInTx } = await import("../../lib/product-create");
const { setReserveTier, suggestReserveTier } = await import("../../lib/stripe-reserve");

let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };

// ---- pure rules
check("pending + restricted -> blocked", !reg.restrictedActivationAllowed("pending", "restricted_use"));
check("pending + general -> allowed", reg.restrictedActivationAllowed("pending", "general_use"));
check("approved + restricted -> allowed", reg.restrictedActivationAllowed("approved", "restricted_use"));
check("not_required + restricted -> allowed", reg.restrictedActivationAllowed("not_required", "restricted_use"));
check("clear only from pending", reg.nextRegulatoryStatus("pending", "clear") === "approved" && reg.nextRegulatoryStatus("approved", "clear") === null && reg.nextRegulatoryStatus("not_required", "clear") === null);
check("reset only from approved", reg.nextRegulatoryStatus("approved", "reset") === "pending" && reg.nextRegulatoryStatus("pending", "reset") === null);
check("suggest: too few orders keeps tier", suggestReserveTier(10, 5, "standard") === "standard");
check("suggest: 1% -> high_risk", suggestReserveTier(200, 2, "standard") === "high_risk");
check("suggest: never lowers", suggestReserveTier(1000, 0, "high_risk") === "high_risk");

const { withPlatformContext } = await import("../../lib/auth-db");
const T = await createTenant(sub, "business", `sab regulatory ${run}`);
const auditCount = (action: string) => withPlatformContext((tx) => tx.auditLog.count({ where: { targetId: T, action } }));
const actor = { id: null, name: "sab-test" };
const mkInput = (name: string, cls: "general_use" | "restricted_use", active: boolean, catId: string) => ({
  name, description: "x", categoryId: catId, price: 10, currency: "USD", images: [], stock: 5, regulatoryClass: cls,
  approvedLabelUrl: cls === "restricted_use" ? `https://res.cloudinary.com/demo/${T}/label.pdf` : undefined, requiresApplicatorCredential: false, isActive: active,
}) as never;
try {
  // F-1747: an ACTIVE restricted product also needs a valid dealer licence on file.
  await prisma.tenant.update({ where: { id: T }, data: { regulatoryReviewStatus: "pending", dealerLicenceNo: "DL-TEST-1", dealerLicenceExpiry: new Date("2099-01-01"), stripeOnboardingComplete: true } }); // F-1673: restricted activation also needs Stripe onboarding
  const catId = await withTenantContext(T, async (tx) => (await tx.category.create({ data: { tenantId: T, name: `c${run}` } })).id);

  // enforcement while pending
  let blocked = false;
  try { await withTenantContext(T, (tx) => createProductInTx(tx, T, mkInput("R1", "restricted_use", true, catId))); } catch (e) { blocked = (e as { code?: string }).code === reg.REGULATORY_PENDING_CODE; }
  check("create ACTIVE restricted product blocked while pending", blocked);
  const inactiveOk = await withTenantContext(T, (tx) => createProductInTx(tx, T, mkInput("R2", "restricted_use", false, catId))).then(() => true, () => false);
  check("create INACTIVE restricted product allowed while pending", inactiveOk);
  const generalOk = await withTenantContext(T, (tx) => createProductInTx(tx, T, mkInput("G1", "general_use", true, catId))).then(() => true, () => false);
  check("general commerce not blocked while pending", generalOk);

  // clear
  const c1 = await reg.applyRegulatoryAction({ tenantId: T, action: "clear", note: "docs verified", actor });
  check("clear from pending ok", c1.ok && c1.to === "approved");
  const c2 = await reg.applyRegulatoryAction({ tenantId: T, action: "clear", note: "again", actor });
  check("replayed clear rejected (not_pending)", !c2.ok && c2.code === "not_pending");
  const aud = await auditCount("tenant_regulatory_cleared");
  check("exactly one cleared audit row", aud === 1, `n=${aud}`);
  const nowOk = await withTenantContext(T, (tx) => createProductInTx(tx, T, mkInput("R3", "restricted_use", true, catId))).then(() => true, () => false);
  check("restricted ACTIVE allowed after clear", nowOk);

  // reset deactivates restricted in same tx
  const r1 = await reg.applyRegulatoryAction({ tenantId: T, action: "reset", note: "licence lapsed", actor });
  check("reset ok and reports 1 deactivated", r1.ok && r1.deactivated === 1, JSON.stringify(r1));
  const rows = await withTenantContext(T, (tx) => tx.product.findMany({ where: { tenantId: T }, select: { name: true, isActive: true } }));
  const by = Object.fromEntries(rows.map((r) => [r.name, r.isActive]));
  check("restricted deactivated, general untouched", by["R3"] === false && by["G1"] === true, JSON.stringify(by));
  // concurrent clear x2 -> exactly one winner
  const [a, b] = await Promise.all([reg.applyRegulatoryAction({ tenantId: T, action: "clear", note: "n1", actor }), reg.applyRegulatoryAction({ tenantId: T, action: "clear", note: "n2", actor })]);
  check("concurrent clear: exactly one winner", [a, b].filter((x) => x.ok).length === 1, `${a.ok}/${b.ok}`);
  const nr = await prisma.tenant.update({ where: { id: T }, data: { regulatoryReviewStatus: "not_required" } });
  const x = await reg.applyRegulatoryAction({ tenantId: T, action: "clear", note: "n", actor });
  check("not_required tenant has no review to clear", nr.id === T && !x.ok && x.code === "no_review");

  // reserve tier
  const s1 = await setReserveTier({ tenantId: T, tier: "elevated", reason: "dispute spike", actor });
  const s2 = await setReserveTier({ tenantId: T, tier: "elevated", reason: "dup", actor });
  check("reserve tier set once, replay is unchanged", s1.ok && !s2.ok && s2.code === "unchanged");
  const ra = await auditCount("tenant_reserve_tier_changed");
  check("reserve tier audited once", ra === 1, `n=${ra}`);
  const nf = await setReserveTier({ tenantId: "nope", tier: "high_risk", reason: "x", actor });
  check("unknown tenant -> not_found", !nf.ok && nf.code === "not_found");
} finally {
  await withTenantContext(T, async (tx) => { await tx.product.deleteMany({ where: { tenantId: T } }); await tx.category.deleteMany({ where: { tenantId: T } }); }).catch(() => undefined);
  await purgeTenant(T);
  await prisma.$disconnect();
}
if (failed) { console.error(`${failed} FAILED`); process.exit(1); }
console.log("all passed");
