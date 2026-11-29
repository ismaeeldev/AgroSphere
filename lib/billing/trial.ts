import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { suspendTenantInTx } from "@/lib/tenant-lifecycle";
import { invalidateTenantCache } from "@/lib/tenant-cache";
import { sendTrialReminder, sendTrialSuspensionNotice } from "@/lib/notifications/platform-billing";
import { errSummary } from "@/lib/stripe/err-summary";
import { writeOutbox } from "@/lib/notifications/outbox";
import { getGracePeriodDays } from "./settings";
import { reconcileSubscriptionFromStripe } from "./subscription-checkout";

// DEC-1: 14-day trial for NEW tenants (set at approval), then the configured grace (default 7 days), then suspension unless the tenant
// subscribed (A-001 flow clears trialEndsAt). trialEndsAt NULL = grandfathered (existing tenants are never auto-suspended by this job).
export const TRIAL_DAYS = 14;
export const TRIAL_REMINDER_DAYS = 3;
const DAY_MS = 86_400_000;

export function trialEndFrom(approvedAt: Date): Date {
  return new Date(approvedAt.getTime() + TRIAL_DAYS * DAY_MS);
}

/** Whole days left in the trial (ceil, never negative); null for a grandfathered/subscribed tenant. */
export function trialDaysRemaining(trialEndsAt: Date | null, now: Date): number | null {
  if (!trialEndsAt) return null;
  return Math.max(0, Math.ceil((trialEndsAt.getTime() - now.getTime()) / DAY_MS));
}

export interface TrialTenant {
  status: string;
  deletedAt: Date | null;
  isDemo: boolean;
  trialEndsAt: Date | null;
  stripeSubscriptionId: string | null;
  trialReminderSentAt: Date | null;
  trialReminderStage?: number;
}
export type TrialDecision = "none" | "remind" | "suspend";

/** Pure decision for one tenant (unit-tested at the boundaries). */
export function decideTrialAction(t: TrialTenant, now: Date, graceDays: number): TrialDecision {
  if (t.status !== "active" || t.deletedAt || t.isDemo) return "none";
  if (!t.trialEndsAt || t.stripeSubscriptionId) return "none"; // grandfathered or subscribed
  const end = t.trialEndsAt.getTime();
  if (now.getTime() >= end + graceDays * DAY_MS) return "suspend";
  if (now.getTime() < end && end - now.getTime() <= TRIAL_REMINDER_DAYS * DAY_MS && !t.trialReminderSentAt) return "remind";
  return "none";
}

export type TrialReminderStage = 0 | 1 | 2 | 3 | 4 | 5;
/**
 * F-116: the highest reminder stage that is DUE now (0 = none): 1 = 7 days left, 2 = 3 days, 3 = 1 day, 4 = trial ended (grace started),
 * 5 = last grace day. Only the highest due stage is sent, so a missed job run never sends a burst of stale emails.
 */
export function dueTrialReminderStage(t: TrialTenant, now: Date, graceDays: number): TrialReminderStage {
  if (decideTrialAction(t, now, graceDays) === "suspend" || t.status !== "active" || t.deletedAt || t.isDemo || !t.trialEndsAt || t.stripeSubscriptionId) return 0;
  const end = t.trialEndsAt.getTime();
  const n = now.getTime();
  if (n >= end + Math.max(1, graceDays) * DAY_MS - DAY_MS && graceDays >= 1 && n >= end) return 5;
  if (n >= end) return 4;
  const left = end - n;
  if (left <= DAY_MS) return 3;
  if (left <= 3 * DAY_MS) return 2;
  if (left <= 7 * DAY_MS) return 1;
  return 0;
}

export interface TrialDeps {
  now: () => Date;
  graceDays: () => Promise<number>;
  remind: typeof sendTrialReminder;
  notifySuspended: typeof sendTrialSuspensionNotice;
  invalidateCache: (subdomain: string) => Promise<void>;
  /** F-119: true when Stripe already has a live subscription for the tenant (adopted); the tenant must then not be suspended. */
  reconcile: (tenantId: string) => Promise<boolean>;
  /** Tests only: restrict the run to one tenant. Production passes nothing. */
  onlyTenantId?: string;
}
const defaults: TrialDeps = { now: () => new Date(), graceDays: getGracePeriodDays, remind: sendTrialReminder, notifySuspended: sendTrialSuspensionNotice, invalidateCache: invalidateTenantCache, reconcile: (id) => reconcileSubscriptionFromStripe(id) };

type TrialRow = {
  id: string;
  name: string;
  subdomain: string;
  ownerEmail: string | null;
  status: string;
  deletedAt: Date | null;
  isDemo: boolean;
  trialEndsAt: Date | null;
  stripeSubscriptionId: string | null;
  trialReminderSentAt: Date | null;
  trialReminderStage?: number;
};

export async function runTrialExpiry(deps: TrialDeps = defaults): Promise<{ checked: number; reminded: number; suspended: number }> {
  const now = deps.now();
  const grace = await deps.graceDays();
  // F-3902: page through ALL candidates in id order (the old single take:500 with no ordering starved the rest forever).
  const PAGE = 500;
  let cursor: string | undefined;
  let checked = 0;
  let reminded = 0;
  let suspended = 0;
  for (;;) {
    const rows = await withPlatformContext((tx) =>
      tx.tenant.findMany({
        where: { status: "active", deletedAt: null, isDemo: false, trialEndsAt: { not: null }, stripeSubscriptionId: null, ...(deps.onlyTenantId ? { id: deps.onlyTenantId } : {}) },
        select: { id: true, name: true, subdomain: true, ownerEmail: true, status: true, deletedAt: true, isDemo: true, trialEndsAt: true, stripeSubscriptionId: true, trialReminderSentAt: true, trialReminderStage: true },
        orderBy: { id: "asc" },
        take: PAGE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      })
    );
    checked += rows.length;
    for (const t of rows) await processTrialTenant(t);
    if (rows.length < PAGE) break;
    cursor = rows[rows.length - 1].id;
  }
  async function processTrialTenant(t: TrialRow): Promise<void> {
    const action = decideTrialAction(t, now, grace);
    const stage = action === "suspend" ? 0 : dueTrialReminderStage(t, now, grace);
    if (stage > 0) {
      if (stage <= (t.trialReminderStage ?? 0)) return;
      // Claim first (conditional UPDATE on the stage) so a retry/overlap sends each stage once.
      const won = await withPlatformContext((tx) => tx.tenant.updateMany({ where: { id: t.id, trialReminderStage: { lt: stage }, stripeSubscriptionId: null }, data: { trialReminderStage: stage, trialReminderSentAt: now } }));
      if (won.count !== 1) return;
      reminded += 1;
      const kind = stage === 5 ? "last_grace_day" : stage === 4 ? "trial_ended" : "before_end";
      if (t.ownerEmail) {
        // F-3901: a failed send releases the claim so the next run retries this stage (dunning pattern), instead of losing the reminder.
        try {
          await deps.remind({ to: t.ownerEmail, tenantName: t.name, daysLeft: trialDaysRemaining(t.trialEndsAt, now) ?? 0, kind });
        } catch (e) {
          console.error("[trial] reminder failed, claim released for retry:", errSummary(e));
          reminded -= 1;
          await withPlatformContext((tx) =>
            tx.tenant.updateMany({ where: { id: t.id, trialReminderStage: stage }, data: { trialReminderStage: t.trialReminderStage ?? 0, trialReminderSentAt: t.trialReminderSentAt } })
          ).catch((e2) => console.error("[trial] claim release failed:", errSummary(e2)));
        }
      }
    } else if (action === "suspend") {
      // F-119: a tenant that paid in Stripe while the webhook was missed must never be suspended. Fail CLOSED on the safe side: if Stripe cannot be
      // asked, skip this run (the job runs again) rather than suspend a possibly-paying tenant.
      let adopted = false;
      try {
        adopted = await deps.reconcile(t.id);
      } catch (e) {
        console.error("[trial] subscription reconcile failed, suspension skipped this run:", errSummary(e));
        return;
      }
      if (adopted) return;
      const ok = await withPlatformContext(async (tx) => {
        const fresh = await tx.tenant.findUnique({ where: { id: t.id }, select: { stripeSubscriptionId: true } });
        if (!fresh || fresh.stripeSubscriptionId) return false; // subscribed concurrently
        return suspendTenantInTx(tx, t.id, "billing", "Trial and grace period ended without a subscription", { id: null, name: "system:trial-expiry" }, AUDIT_ACTIONS.TENANT_AUTO_SUSPENDED_BILLING);
      });
      if (!ok) return;
      suspended += 1;
      await deps.invalidateCache(t.subdomain).catch((e) => console.error("[trial] cache invalidation failed:", errSummary(e)));
      if (t.ownerEmail) {
        // F-3900: the suspension is already committed and the tenant drops out of the candidate query, so a failed notice must be durable.
        await deps.notifySuspended({ to: t.ownerEmail, tenantName: t.name }).catch(async (e) => {
          console.error("[trial] notice failed, queued in outbox:", errSummary(e));
          await writeOutbox({ tenantId: t.id, kind: "billing_notice_email", dedupeKey: `trial-suspended:${t.id}`, payload: { template: "trial_suspension", to: t.ownerEmail, tenantName: t.name } });
        });
      }
    }
  }
  return { checked, reminded, suspended };
}
