// Audit B SA-199: onboarding sequence. Pure step logic + DB run with a fake clock restricted to one throwaway tenant. Purged.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-b-onboarding-db.test.mts
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
const { dueOnboardingStep, runOnboardingSequence, onboardingEmail } = await import("../../lib/onboarding-sequence");
const { prisma } = await import("../../lib/prisma");
const { withPlatformContext } = await import("../../lib/auth-db");
let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };
check("step logic", dueOnboardingStep(2.9, []) === null && dueOnboardingStep(3, []) === 1 && dueOnboardingStep(3, [1]) === null && dueOnboardingStep(7, [1]) === 2 && dueOnboardingStep(7, []) === 2 && dueOnboardingStep(7, [2]) === null && dueOnboardingStep(31, []) === null && dueOnboardingStep(-1, []) === null);
check("email escapes the store name", onboardingEmail({ name: "<b>x</b>", subdomain: "s" }, 1).html.includes("&lt;b&gt;"));
const run = Date.now().toString(36);
let T2: string | undefined;
const T = await createTenant(`sab-ob-${run}`, "standard", `sab ob ${run}`);
try {
  await prisma.tenant.update({ where: { id: T }, data: { ownerEmail: `own@sab-ob-${run}.example.test` } });
  await withPlatformContext((tx) => tx.auditLog.create({ data: { actorUserId: null, actorNameSnapshot: "test", tenantId: null, action: "tenant_approved", targetType: "Tenant", targetId: T, metadata: {} } }));
  const sent: { subject: string; idempotencyKey?: string }[] = [];
  const mk = (days: number) => ({ only: (id: string) => id === T, now: () => new Date(Date.now() + days * 86_400_000), send: (async (p: { subject: string; idempotencyKey?: string }) => { sent.push(p); return { id: "x" }; }) as never });
  const r0 = await runOnboardingSequence(mk(2));
  check("day 2: nothing", sent.length === 0, JSON.stringify(r0));
  await runOnboardingSequence(mk(3.5));
  check("day 3.5: step 1 once", sent.length === 1 && sent[0].idempotencyKey === `onboarding:${T}:1`);
  await runOnboardingSequence(mk(3.6));
  check("replay: no duplicate", sent.length === 1);
  await runOnboardingSequence(mk(7.5));
  check("day 7.5: step 2 once", sent.length === 2 && sent[1].idempotencyKey === `onboarding:${T}:2`);
  await runOnboardingSequence(mk(8));
  check("replay: still 2", sent.length === 2);
  await prisma.tenant.update({ where: { id: T }, data: { stripeOnboardingComplete: true } });
  await runOnboardingSequence({ ...mk(40), now: () => new Date(Date.now() + 5 * 86_400_000) });
  check("onboarded tenant gets nothing more", sent.length === 2);
  // Resend failure on a second tenant: failure counted, NO once-only marker written, so the next run retries.
  T2 = await createTenant(`sab-ob2-${run}`, "standard", `sab ob2 ${run}`);
  await prisma.tenant.update({ where: { id: T2 }, data: { ownerEmail: `own@sab-ob2-${run}.example.test` } });
  await withPlatformContext((tx) => tx.auditLog.create({ data: { actorUserId: null, actorNameSnapshot: "test", tenantId: null, action: "tenant_approved", targetType: "Tenant", targetId: T2!, metadata: {} } }));
  const rf = await runOnboardingSequence({ only: (id) => id === T2, now: () => new Date(Date.now() + 3.5 * 86_400_000), send: (async () => { throw new Error("resend down"); }) as never });
  const n2 = await withPlatformContext((tx) => tx.auditLog.count({ where: { targetId: T2!, action: "tenant_onboarding_nudge_sent" } }));
  check("Resend failure: counted, no marker written", rf.failed === 1 && rf.sent === 0 && n2 === 0, JSON.stringify(rf) + " n2=" + n2);
} finally {
  await purgeTenant(T);
  if (T2) await purgeTenant(T2);
  await prisma.$disconnect();
}
if (failed) { console.error(`${failed} FAILED`); process.exit(1); }
console.log("all passed");
