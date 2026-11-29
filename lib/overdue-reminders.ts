import { prisma } from "@/lib/prisma";
import { getPendingApplicationAge } from "@/lib/pending-application-age";
import { notifyPlatformOwner } from "@/lib/notifications/platform";

// SRS 2.2.1b overdue-application reminders — the plain business logic behind the daily Inngest
// job (lib/inngest/functions/overdue-application-reminder.ts). Kept framework-free so it can be
// exercised directly without the Inngest runtime.
//
// Tenant has no RLS policy (root identity table — Module 2.6), so these are plain Prisma queries.

// De-duplication window. The spec (SRS 2.2.1b / master guide 5.2) says to resend when the last
// reminder is null or older than 24 hours; we DELIBERATELY use 20h instead (not an oversight).
// It is a bit SHORTER than 24h: the job is a once-a-day cron, and
// with a strict 24h cutoff a run that fires a few seconds earlier than yesterday's send time
// (normal scheduler jitter) would see the previous reminder as "only 23h59m old" and skip a whole
// day — turning a daily reminder into an every-other-day one. 20h still makes a second send on
// the same day (redeploy, manual re-trigger, duplicate cron delivery) impossible.
export const REMINDER_COOLDOWN_MS = 20 * 60 * 60 * 1000;

function cooldownCutoff(now: Date): Date {
  return new Date(now.getTime() - REMINDER_COOLDOWN_MS);
}

// Initial candidate query: pending, not reminded within the cooldown, and overdue by business-day
// age (computed in JS — business-day math isn't expressible as a simple SQL date filter).
export async function findOverdueReminderCandidates(now: Date = new Date()): Promise<string[]> {
  const rows = await prisma.tenant.findMany({
    where: {
      status: "pending",
      pendingSince: { not: null },
      OR: [{ lastOverdueReminderSentAt: null }, { lastOverdueReminderSentAt: { lt: cooldownCutoff(now) } }],
    },
    select: { id: true, pendingSince: true },
  });
  return rows.filter((t) => getPendingApplicationAge(t, now).isOverdue).map((t) => t.id);
}

export type ReminderOutcome =
  | { tenantId: string; result: "sent"; businessDays: number }
  | { tenantId: string; result: "skipped"; why: "not_pending" | "not_overdue" | "already_reminded" }
  | { tenantId: string; result: "failed"; error: string };

// Processes ONE candidate. Re-validates everything immediately before sending — the candidate
// list can be stale by the time a large batch reaches a given row (an admin may have approved or
// rejected it meanwhile).
//
// The re-check and the "mark as reminded" write are a SINGLE atomic conditional update (WHERE
// status = 'pending' AND not reminded within the cooldown), the same race-closing pattern as the
// approve/reject routes: if the tenant was approved/rejected since the query, or a concurrent job
// run already claimed it, count is 0 and nothing is sent or written. If the send itself then
// fails, the claim is reverted to its previous value so the next run retries — net effect:
// lastOverdueReminderSentAt only stays set when a reminder was actually sent.
export async function sendOverdueReminderIfStillEligible(
  tenantId: string,
  now: Date = new Date(),
  // Injectable for direct testing of the claim/re-check/de-dup logic without a live email send.
  notify: typeof notifyPlatformOwner = notifyPlatformOwner
): Promise<ReminderOutcome> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { status: true, pendingSince: true, name: true, subdomain: true, lastOverdueReminderSentAt: true },
  });
  if (!tenant || tenant.status !== "pending") return { tenantId, result: "skipped", why: "not_pending" };

  const age = getPendingApplicationAge(tenant, now);
  if (!age.isOverdue) return { tenantId, result: "skipped", why: "not_overdue" };

  const claim = await prisma.tenant.updateMany({
    where: {
      id: tenantId,
      status: "pending",
      OR: [{ lastOverdueReminderSentAt: null }, { lastOverdueReminderSentAt: { lt: cooldownCutoff(now) } }],
    },
    data: { lastOverdueReminderSentAt: now },
  });
  if (claim.count !== 1) {
    // Either the status changed between the read above and this write, or another run claimed it.
    const fresh = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { status: true } });
    return { tenantId, result: "skipped", why: fresh?.status === "pending" ? "already_reminded" : "not_pending" };
  }

  try {
    await notify({
      type: "overdue_application",
      tenantId,
      companyName: tenant.name,
      subdomain: tenant.subdomain,
      businessDaysPending: age.businessDays,
    });
  } catch (err) {
    // Revert only our own claim (matched on the exact timestamp we wrote).
    await prisma.tenant.updateMany({
      where: { id: tenantId, lastOverdueReminderSentAt: now },
      data: { lastOverdueReminderSentAt: tenant.lastOverdueReminderSentAt },
    });
    return { tenantId, result: "failed", error: err instanceof Error ? err.message : String(err) };
  }

  return { tenantId, result: "sent", businessDays: age.businessDays };
}
