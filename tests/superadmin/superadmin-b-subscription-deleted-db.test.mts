// Audit B-08: customer.subscription.deleted suspends an active tenant (billing), ignores deleted/demo/unknown/Connect, idempotent.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-b-subscription-deleted-db.test.mts
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const run = Date.now().toString(36);
const { prisma } = await import("../../lib/prisma");
const { stripeEventHandlers } = await import("../../lib/stripe/webhook-router");
const { withPlatformContext } = await import("../../lib/auth-db");
let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };
const ev = (id: string, extra: Record<string, unknown> = {}) => ({ id: "evt_" + id, type: "customer.subscription.deleted", data: { object: { id } }, ...extra }) as never;
const h = stripeEventHandlers["customer.subscription.deleted"];
const A = await createTenant(`sab-sd-a-${run}`, "standard", "sab sd a");
const B = await createTenant(`sab-sd-b-${run}`, "standard", "sab sd b");
const status = async (id: string) => (await prisma.tenant.findUniqueOrThrow({ where: { id }, select: { status: true, suspensionReason: true } }));
try {
  check("handler registered", typeof h === "function");
  await prisma.tenant.update({ where: { id: A }, data: { stripeSubscriptionId: `sub_sd_a_${run}` } });
  await prisma.tenant.update({ where: { id: B }, data: { stripeSubscriptionId: `sub_sd_b_${run}`, deletedAt: new Date(), deletionRecoveryExpiresAt: new Date(Date.now() + 86400000) } });
  await h(ev(`sub_sd_a_${run}`, { account: "acct_x" }));
  check("Connect-account event ignored", (await status(A)).status === "active");
  await h(ev("sub_unknown"));
  await h(ev(`sub_sd_b_${run}`));
  check("deleted tenant's subscription cancel ignored", (await status(B)).status === "active");
  await h(ev(`sub_sd_a_${run}`));
  const s = await status(A);
  check("active tenant suspended (billing)", s.status === "suspended" && s.suspensionReason === "billing", JSON.stringify(s));
  await h(ev(`sub_sd_a_${run}`));
  const n = await withPlatformContext((tx) => tx.auditLog.count({ where: { targetId: A, action: "tenant_suspended" } }));
  check("replay is idempotent (one audit row)", n === 1, `n=${n}`);
} finally {
  await purgeTenant(A); await purgeTenant(B);
  await prisma.$disconnect();
}
if (failed) { console.error(`${failed} FAILED`); process.exit(1); }
console.log("all passed");
