import { prisma } from "@/lib/prisma";
import { withPlatformContext } from "@/lib/auth-db";

// Audit B: read-only data for the platform System page (SA-112 Stripe Connect health, backups, deletion queue, job registry).

export type ConnectState = "not_started" | "incomplete" | "restricted_or_deauthorized" | "deauthorized" | "healthy";

/** Pure classifier. `stripeDetailsSubmitted=false` with an account id means never finished onboarding OR deauthorized (the handler clears both flags). */
export function classifyConnect(t: { stripeConnectAccountId: string | null; stripeOnboardingComplete: boolean; stripeDetailsSubmitted: boolean; stripeDeauthorizedAt?: Date | null }): ConnectState {
  if (!t.stripeConnectAccountId) return "not_started";
  if (t.stripeOnboardingComplete) return "healthy";
  if (t.stripeDeauthorizedAt) return "deauthorized"; // U-5: the account.application.deauthorized webhook recorded it
  return t.stripeDetailsSubmitted ? "restricted_or_deauthorized" : "incomplete";
}

export interface ConnectHealth {
  counts: Record<ConnectState, number>;
  attention: { id: string; name: string; subdomain: string; state: ConnectState; disabledReason: string | null; lastEventAt: Date | null }[];
}

export async function getConnectHealth(): Promise<ConnectHealth> {
  const rows = await prisma.tenant.findMany({
    where: { status: "active", deletedAt: null, isDemo: false },
    select: { id: true, name: true, subdomain: true, stripeConnectAccountId: true, stripeOnboardingComplete: true, stripeDetailsSubmitted: true, stripeDeauthorizedAt: true, stripeDisabledReason: true, stripeLastAccountEventAt: true },
    orderBy: { name: "asc" },
  });
  const counts: Record<ConnectState, number> = { not_started: 0, incomplete: 0, restricted_or_deauthorized: 0, deauthorized: 0, healthy: 0 };
  const attention: ConnectHealth["attention"] = [];
  for (const r of rows) {
    const state = classifyConnect(r);
    counts[state]++;
    if (state !== "healthy") attention.push({ id: r.id, name: r.name, subdomain: r.subdomain, state, disabledReason: r.stripeDisabledReason, lastEventAt: r.stripeLastAccountEventAt });
  }
  return { counts, attention };
}

export async function getBackupHistory(limit = 20) {
  return withPlatformContext((tx) =>
    tx.backupRun.findMany({ orderBy: { startedAt: "desc" }, take: limit, select: { id: true, startedAt: true, finishedAt: true, status: true, trigger: true, sizeBytes: true, verified: true, prunedCount: true, error: true } }),
  );
}

export async function getDeletionQueue() {
  return prisma.tenant.findMany({
    where: { deletedAt: { not: null } },
    select: { id: true, name: true, subdomain: true, deletedAt: true, deletionRecoveryExpiresAt: true, hardDeletedAt: true, subdomainRetired: true },
    orderBy: { deletedAt: "desc" },
    take: 100,
  });
}

// Static registry of platform Inngest functions (id, schedule, purpose). Run history is held by Inngest (dashboard / API with a signing key);
// the app DB records only BackupRun and a few job side-effects, so "last success" is shown where a DB signal exists.
export interface JobInfo { id: string; schedule: string; area: string }
/** Expected maximum gap between healthy invocations, from the schedule text; null for event-driven functions. */
export function maxGapMs(schedule: string): number | null {
  if (schedule.startsWith("event")) return null;
  if (schedule.startsWith("every 5 min")) return 15 * 60_000;
  if (schedule.startsWith("every 15 min")) return 45 * 60_000;
  if (schedule.startsWith("hourly")) return 150 * 60_000;
  if (schedule.startsWith("daily")) return 26 * 3_600_000;
  return null;
}
export const PLATFORM_JOBS: JobInfo[] = [
  { id: "billing-grace-suspension", schedule: "hourly :07", area: "Billing" },
  { id: "billing-grandfather-expiry", schedule: "daily 03:30 UTC", area: "Billing" },
  { id: "billing-trial-expiry", schedule: "hourly :45", area: "Billing" },
  { id: "billing-plan-price-changed", schedule: "event", area: "Billing" },
  { id: "billing-price-reconcile", schedule: "daily 04:10 UTC", area: "Billing" },
  { id: "tenant-deletion-expiry", schedule: "daily 03:00 UTC", area: "Lifecycle" },
  { id: "tenant-deletion-export", schedule: "event tenant/deleted", area: "Lifecycle" },
  { id: "overdue-application-reminder", schedule: "daily 09:00 UTC", area: "Lifecycle" },
  { id: "tenant-onboarding-sequence", schedule: "daily 09:30 UTC", area: "Lifecycle" },
  { id: "purge-expired-application-drafts", schedule: "daily 04:30 UTC", area: "Retention" },
  { id: "orphan-stripe-cleanup", schedule: "daily 04:45 UTC", area: "Retention" },
  { id: "purge-expired-stripe-webhook-events", schedule: "daily 04:00 UTC", area: "Retention" },
  { id: "data-retention-sweep", schedule: "daily 05:15 UTC", area: "Retention" },
  { id: "logical-backup", schedule: "daily 02:30 UTC", area: "Backups" },
  { id: "process-stripe-webhook", schedule: "event", area: "Stripe" },
  { id: "order-fee-reconcile", schedule: "event", area: "Stripe" },
  { id: "reconciliation-sweep", schedule: "hourly :17", area: "Stripe" },
  { id: "dispute-evidence-reminders", schedule: "hourly :33", area: "Stripe" },
  { id: "notification-outbox-retry", schedule: "every 5 min", area: "Email" },
  { id: "tenant-invite-retry", schedule: "every 15 min", area: "Email" },
  { id: "synthetic-checks", schedule: "every 5 min", area: "Observability" },
  { id: "platform-analytics-snapshot", schedule: "hourly :17", area: "Observability" },
  { id: "ai-cost-anomaly-alert", schedule: "hourly :07", area: "Observability" },
];
