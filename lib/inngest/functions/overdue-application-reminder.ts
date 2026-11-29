import { inngest } from "@/lib/inngest/client";
import { expireStaleApplications } from "@/lib/applications/expire";
import { findOverdueReminderCandidates, sendOverdueReminderIfStillEligible } from "@/lib/overdue-reminders";

// SRS 2.2.1b: daily reminder to the platform owner for every application pending > 5 business
// days. Each tenant is its own memoized step, so an Inngest retry/replay of this run never
// re-executes (re-sends) a step that already completed. Per-tenant eligibility is re-checked
// atomically inside sendOverdueReminderIfStillEligible right before sending (see that function).
// A failed send is returned as a "failed" outcome rather than thrown, so one bad send doesn't
// abort the remaining tenants; tomorrow's run retries it (its claim was reverted).
export const overdueApplicationReminder = inngest.createFunction(
  {
    id: "overdue-application-reminder",
    name: "Overdue tenant application reminder",
    triggers: [{ cron: "TZ=UTC 0 9 * * *" }],
    // Never two overlapping runs of this job.
    concurrency: { limit: 1 },
  },
  async ({ step }) => {
    const candidateIds = await step.run("find-overdue-candidates", () => findOverdueReminderCandidates());

    const outcomes = [];
    for (const tenantId of candidateIds) {
      outcomes.push(await step.run(`remind-${tenantId}`, () => sendOverdueReminderIfStillEligible(tenantId)));
    }

    // F-108: a pending application that nobody decided in 60 days stops holding its subdomain: it is closed (rejected, name released) so it can be reapplied.
    const expired = await step.run("expire-stale-applications", () => expireStaleApplications());

    return {
      expired,
      candidates: candidateIds.length,
      sent: outcomes.filter((o) => o.result === "sent").length,
      outcomes,
    };
  }
);
