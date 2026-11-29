import { inngest } from "@/lib/inngest/client";
import { getStripe } from "@/lib/stripe/client";
import { cleanupOrphanStripeObjects } from "@/lib/payments/orphan-stripe-cleanup";

// Closing pass F: daily 04:45 UTC (after the 04:00 webhook purge and 04:30 draft purge). Deletes Stripe coupons/Customers created at
// checkout for orders that were cancelled, failed or abandoned more than 7 days ago. See lib/payments/orphan-stripe-cleanup.ts.
export const orphanStripeCleanup = inngest.createFunction(
  {
    id: "orphan-stripe-cleanup",
    name: "Orphan Stripe coupons and Customers cleanup",
    triggers: [{ cron: "TZ=UTC 45 4 * * *" }],
    concurrency: { limit: 1 },
  },
  async ({ step }) => step.run("cleanup", () => cleanupOrphanStripeObjects(getStripe()))
);
