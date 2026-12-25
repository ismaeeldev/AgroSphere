// Audit B: platform billing webhook handlers - duplicate / late / out-of-order delivery, reactivation rules, Connect events ignored.
// Handlers are called with injected side effects (no email, no Redis). One throwaway tenant, purged.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-b-platform-billing-webhook-db.test.mts
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const run = Date.now().toString(36);
const { prisma } = await import("../../lib/prisma");
const { withPlatformContext } = await import("../../lib/auth-db");
const B = await import("../../lib/stripe/handlers/platform-billing");
const { reactivateTenant } = await import("../../lib/tenant-lifecycle");
let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };

const T = await createTenant(`sab-wh-${run}`, "standard", `sab wh ${run}`);
const cus = `cus_sabwh_${run}`;
try {
  await prisma.tenant.update({ where: { id: T }, data: { stripeCustomerId: cus, ownerEmail: `own@sab-wh-${run}.example.test` } });
  const sent: unknown[] = [];
  let reactivations = 0;
  const deps = {
    sendDunning: async (p: unknown) => { sent.push(p); },
    reactivate: (async (...a: Parameters<typeof reactivateTenant>) => { const ok = await reactivateTenant(...a); if (ok) reactivations++; return ok; }) as never,
    invalidateCache: async () => undefined,
    graceDays: async () => 7,
    now: () => new Date("2026-03-01T10:00:00Z"),
  } as never;
  const at = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);
  const inv = (id: string, extra: Record<string, unknown> = {}) => ({ id, customer: cus, amount_due: 5000, amount_paid: 0, currency: "usd", attempt_count: 1, period_start: at("2026-02-01T00:00:00Z"), period_end: at("2026-03-01T00:00:00Z"), ...extra });
  const ev = (type: string, obj: unknown, iso: string, extra: Record<string, unknown> = {}) => ({ id: "evt_" + Math.random().toString(36).slice(2), type, created: at(iso), data: { object: obj }, ...extra }) as never;
  const row = (id: string) => withPlatformContext((tx) => tx.platformInvoice.findUnique({ where: { stripeInvoiceId: id } }));
  const status = async () => (await prisma.tenant.findUniqueOrThrow({ where: { id: T }, select: { status: true, suspensionReason: true } }));

  // duplicate + same-day retry -> one reminder
  await B.handleInvoicePaymentFailed(ev("invoice.payment_failed", inv("in_a"), "2026-03-01T10:00:00Z"), deps);
  await B.handleInvoicePaymentFailed(ev("invoice.payment_failed", inv("in_a"), "2026-03-01T10:00:00Z"), deps);
  await B.handleInvoicePaymentFailed(ev("invoice.payment_failed", inv("in_a", { attempt_count: 2 }), "2026-03-01T18:00:00Z"), deps);
  check("duplicate and same-day retry deliveries: exactly one dunning reminder", sent.length === 1, `n=${sent.length}`);
  // out-of-order: an EARLIER failure arriving late moves the grace anchor back, never forward
  await B.handleInvoicePaymentFailed(ev("invoice.payment_failed", inv("in_a"), "2026-02-27T10:00:00Z"), deps);
  check("late earlier failure: anchor = earliest ever seen", (await row("in_a"))!.firstPaymentFailedAt!.toISOString().startsWith("2026-02-27"));
  await B.handleInvoicePaymentFailed(ev("invoice.payment_failed", inv("in_a"), "2026-03-05T10:00:00Z"), deps);
  check("later failure never moves the anchor forward", (await row("in_a"))!.firstPaymentFailedAt!.toISOString().startsWith("2026-02-27"));

  // paid is terminal: failure arriving AFTER success changes nothing and sends nothing
  await B.handleInvoicePaymentSucceeded(ev("invoice.payment_succeeded", inv("in_a", { amount_paid: 5000 }), "2026-03-02T10:00:00Z"), deps);
  const n = sent.length;
  await B.handleInvoicePaymentFailed(ev("invoice.payment_failed", inv("in_a"), "2026-03-02T09:00:00Z"), deps);
  check("failed-after-paid: stays paid, no reminder", (await row("in_a"))!.status === "paid" && sent.length === n);
  await B.handleInvoicePaymentSucceeded(ev("invoice.payment_succeeded", inv("in_a", { amount_paid: 5000 }), "2026-03-02T10:00:00Z"), deps);
  check("duplicate success is idempotent (one row)", (await withPlatformContext((tx) => tx.platformInvoice.count({ where: { stripeInvoiceId: "in_a" } }))) === 1);

  // reactivation rules
  await prisma.tenant.update({ where: { id: T }, data: { status: "suspended", suspensionReason: "billing", suspendedAt: new Date() } });
  await B.handleInvoicePaymentFailed(ev("invoice.payment_failed", inv("in_b"), "2026-03-03T10:00:00Z"), deps);
  await B.handleInvoicePaymentFailed(ev("invoice.payment_failed", inv("in_c"), "2026-03-03T11:00:00Z"), deps);
  await B.handleInvoicePaymentSucceeded(ev("invoice.payment_succeeded", inv("in_b", { amount_paid: 5000 }), "2026-03-04T10:00:00Z"), deps);
  check("paying one of two open invoices does NOT reactivate", (await status()).status === "suspended");
  await B.handleInvoicePaymentSucceeded(ev("invoice.payment_succeeded", inv("in_c", { amount_paid: 5000 }), "2026-03-04T11:00:00Z"), deps);
  check("paying the last open invoice reactivates a billing suspension", (await status()).status === "active" && reactivations === 1);
  await B.handleInvoicePaymentSucceeded(ev("invoice.payment_succeeded", inv("in_c", { amount_paid: 5000 }), "2026-03-04T11:00:00Z"), deps);
  check("duplicate success does not reactivate/audit twice", reactivations === 1);
  await prisma.tenant.update({ where: { id: T }, data: { status: "suspended", suspensionReason: "policy_violation" } });
  await B.handleInvoicePaymentFailed(ev("invoice.payment_failed", inv("in_d"), "2026-03-05T10:00:00Z"), deps);
  await B.handleInvoicePaymentSucceeded(ev("invoice.payment_succeeded", inv("in_d", { amount_paid: 5000 }), "2026-03-05T11:00:00Z"), deps);
  check("a payment never lifts a policy-violation suspension", (await status()).status === "suspended" && reactivations === 1);

  // ignored events
  const before = await withPlatformContext((tx) => tx.platformInvoice.count({ where: { tenantId: T } }));
  await B.handleInvoicePaymentFailed(ev("invoice.payment_failed", inv("in_e"), "2026-03-06T10:00:00Z", { account: "acct_connect" }), deps);
  await B.handleInvoicePaymentFailed(ev("invoice.payment_failed", inv("in_f", { customer: "cus_unknown_x" }), "2026-03-06T10:00:00Z"), deps);
  check("Connect-account and unknown-customer invoices are ignored", (await withPlatformContext((tx) => tx.platformInvoice.count({ where: { tenantId: T } }))) === before && !(await row("in_e")) && !(await row("in_f")));
  // void of an open invoice never overwrites paid
  await B.handleInvoiceVoided(ev("invoice.voided", inv("in_a"), "2026-03-07T10:00:00Z"), deps);
  check("void after paid never overwrites paid", (await row("in_a"))!.status === "paid");
} finally {
  await withPlatformContext((tx) => tx.platformInvoice.deleteMany({ where: { tenantId: T } })).catch(() => undefined);
  await purgeTenant(T);
  await prisma.$disconnect();
}
if (failed) { console.error(`${failed} FAILED`); process.exit(1); }
console.log("all passed");
