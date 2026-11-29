import { inngest } from "@/lib/inngest/client";
import { runOnboardingSequence } from "@/lib/onboarding-sequence";

// SA-199: daily tenant onboarding nudges (day 3 / day 7 after approval while Stripe onboarding is incomplete). Idempotent (see lib/onboarding-sequence.ts).
export const tenantOnboardingSequence = inngest.createFunction(
  { id: "tenant-onboarding-sequence", name: "Tenant onboarding email sequence", triggers: [{ cron: "TZ=UTC 30 9 * * *" }], concurrency: { limit: 1 } },
  async ({ step }) =>
    step.run("send-due-nudges", async () => {
      const r = await runOnboardingSequence();
      // Retried by Inngest; steps already sent are skipped via the audit marker and deduped by the Resend idempotency key.
      if (r.failed > 0) throw new Error(`onboarding sequence: ${r.failed} send(s) failed`);
      return r;
    })
);
