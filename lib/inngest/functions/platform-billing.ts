import { inngest } from "@/lib/inngest/client";
import { prisma } from "@/lib/prisma";
import { getStripe } from "@/lib/stripe/client";
import { runTrialExpiry } from "@/lib/billing/trial";
import { applyDuePendingPlanChanges } from "@/lib/billing/self-service";
import { runGraceSuspension, runGrandfatherExpiry } from "@/lib/billing/jobs";
import { updateSubscriptionPrice } from "@/lib/billing/stripe-subscription";
import { sendRelockNotice } from "@/lib/notifications/platform-billing";
import { notifyGrandfatheredTenants } from "@/lib/billing/plan-price-notify";
import { runPriceReconcile } from "@/lib/billing/price-reconcile";
import type { PlanTier } from "@prisma/client";

// Module 13.1 scheduled jobs. Hourly grace-period check and a daily grandfather-expiry sweep. Both are idempotent (conditional
// UPDATEs), so a retry or an overlapping run cannot double-act.
export const billingGraceSuspension = inngest.createFunction(
  { id: "billing-grace-suspension", name: "Platform billing - suspend after grace period", triggers: [{ cron: "TZ=UTC 7 * * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => step.run("suspend-overdue", () => runGraceSuspension())
);

// DEC-1: daily trial expiry (T-3 reminder, suspend after trial + grace without a subscription; grandfathered tenants have no trialEndsAt).
export const billingTrialExpiry = inngest.createFunction(
  { id: "billing-trial-expiry", name: "Platform billing - trial expiry reminders and suspension", triggers: [{ cron: "TZ=UTC 45 * * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => step.run("trial-expiry", () => runTrialExpiry())
);

// F-3904 / F-424: daily safety net for scheduled plan downgrades. The Stripe period-rollover webhook normally applies them; if that event is
// lost (or currentPeriodEnd was never mirrored) this sweep still applies every downgrade whose period has ended. Idempotent (conditional UPDATE).
export const billingApplyPendingPlanChanges = inngest.createFunction(
  { id: "billing-apply-pending-plan-changes", name: "Platform billing - apply scheduled downgrades at period end", triggers: [{ cron: "TZ=UTC 20 4 * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => step.run("apply-pending-plan-changes", () => applyDuePendingPlanChanges())
);

export const billingGrandfatherExpiry = inngest.createFunction(
  { id: "billing-grandfather-expiry", name: "Platform billing - grandfather expiry re-lock", triggers: [{ cron: "TZ=UTC 30 3 * * *" }], concurrency: { limit: 1 } },
  async ({ step }) =>
    step.run("relock-expired", () =>
      runGrandfatherExpiry({
        now: () => new Date(),
        notify: sendRelockNotice,
        syncStripe: async (tenantId, newMinor) => {
          const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { stripeSubscriptionId: true, plan: true } });
          if (!t?.stripeSubscriptionId) return;
          await updateSubscriptionPrice(getStripe(), t.stripeSubscriptionId, newMinor, t.plan, "relock");
        },
      })
    )
);

// B-09: daily drift repair between the effective price in the DB and the Stripe subscription (see lib/billing/price-reconcile.ts).
export const billingPriceReconcile = inngest.createFunction(
  { id: "billing-price-reconcile", name: "Platform billing - repair subscription price drift", triggers: [{ cron: "TZ=UTC 10 4 * * *" }], concurrency: { limit: 1 } },
  async ({ step }) =>
    {
      // F-3903: batched; each batch is its own step so no step runs past the route's maxDuration, and the cursor walks every tenant.
      let cursor: string | null = null;
      let checked = 0;
      let failed = 0;
      for (let i = 0; i < 10_000; i++) {
        const r: { checked: number; failed: number; nextCursor: string | null } = await step.run(`reconcile-${i}`, async () => {
          const b = await runPriceReconcile({ now: () => new Date(), updatePrice: (sub, minor, plan) => updateSubscriptionPrice(getStripe(), sub, minor, plan, "relock") }, { afterId: cursor });
          if (b.failed > 0) throw new Error(`price reconcile batch ${i}: ${b.failed} subscription(s) could not be synced`); // idempotent, so retry is safe
          return b;
        });
        checked += r.checked;
        failed += r.failed;
        if (!r.nextCursor) break;
        cursor = r.nextCursor;
      }
      return { checked, failed };
    }
);

export const billingPlanPriceChanged =inngest.createFunction(
  { id: "billing-plan-price-changed", name: "Platform billing - notify grandfathered tenants of a list price change", triggers: [{ event: "billing/plan-price-changed.v1" }], retries: 3 },
  async ({ event, step }) =>
    step.run("notify", async () => {
      const r = await notifyGrandfatheredTenants((event.data as { tier: PlanTier }).tier, (event.data as { afterMinor: number }).afterMinor);
      // Sends carry idempotency keys, so throwing here makes Inngest retry only the failed recipients (B-05).
      if (r.failed > 0) throw new Error(`plan-price notice: ${r.failed} send(s) failed`);
      return r;
    })
);
