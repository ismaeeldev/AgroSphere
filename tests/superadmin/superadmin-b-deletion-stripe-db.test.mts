// Audit B-06: a hard-deleted tenant's platform Stripe subscription must be cancelled (it was never cancelled -> billing continued forever).
// Stripe is injected via purgeDeps (no network). ONE throwaway tenant, purged.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-b-deletion-stripe-db.test.mts
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const { prisma } = await import("../../lib/prisma");
const { hardDeleteTenant, purgeDeps } = await import("../../lib/inngest/functions/tenant-deletion-expiry");
const { cancelSubscriptionNow } = await import("../../lib/billing/stripe-subscription");
const run = Date.now().toString(36);
let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };

const orig = { ...purgeDeps };
const T = await createTenant(`sab-del-${run}`, "startup", `sab del ${run}`);
try {
  purgeDeps.destroyAsset = async () => true;
  purgeDeps.purgeAssets = async (id) => ({ tenantId: id, ok: true, deleted: 0, calls: 0, retries: 0, foldersDeleted: 0, errors: [] });
  await prisma.tenant.update({
    where: { id: T },
    data: { stripeSubscriptionId: `sub_sab_${run}`, deletedAt: new Date(Date.now() - 40 * 86_400_000), deletionRecoveryExpiresAt: new Date(Date.now() - 86_400_000) },
  });
  const cancelled: string[] = [];
  purgeDeps.cancelSubscription = async () => { throw new Error("stripe timeout"); };
  let threw = false;
  try { await hardDeleteTenant(T); } catch { threw = true; }
  const mid = await prisma.tenant.findUnique({ where: { id: T }, select: { hardDeletedAt: true } });
  check("Stripe failure aborts the purge (retried next sweep), nothing deleted", threw && mid?.hardDeletedAt === null);
  purgeDeps.cancelSubscription = async (id) => { cancelled.push(id); };
  const r = await hardDeleteTenant(T);
  check("retry cancels the subscription once and purges", r.result === "purged" && cancelled.length === 1 && cancelled[0] === `sub_sab_${run}`, JSON.stringify({ r, cancelled }));
  const r2 = await hardDeleteTenant(T);
  check("replay is skipped, no second cancel", r2.result === "skipped" && cancelled.length === 1);

  // cancelSubscriptionNow: missing subscription is success, other errors propagate, args avoid a final invoice
  let args: unknown;
  await cancelSubscriptionNow({ subscriptions: { cancel: async (_id: string, a: unknown) => { args = a; return {}; } } } as never, "sub_x");
  check("cancel uses invoice_now:false, prorate:false", JSON.stringify(args) === JSON.stringify({ invoice_now: false, prorate: false }));
  await cancelSubscriptionNow({ subscriptions: { cancel: async () => { throw Object.assign(new Error("gone"), { code: "resource_missing" }); } } } as never, "sub_y");
  check("already-cancelled/missing subscription is idempotent success", true);
  let propagated = false;
  try { await cancelSubscriptionNow({ subscriptions: { cancel: async () => { throw Object.assign(new Error("api"), { statusCode: 500 }); } } } as never, "sub_z"); } catch { propagated = true; }
  check("other Stripe errors propagate", propagated);
} finally {
  Object.assign(purgeDeps, orig);
  await purgeTenant(T);
  await prisma.$disconnect();
}
if (failed) { console.error(`${failed} FAILED`); process.exit(1); }
console.log("all passed");
