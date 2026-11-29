import { inngest } from "../client";
import { RETENTION_CATEGORIES, finishRetentionRun, runRetentionCategory, startRetentionRun, type CategoryResult } from "@/lib/retention/sweep";

// Module 14.5 (SRS 5.15.1) - ONE daily retention sweep on the shared Inngest infrastructure. 05:15 UTC is staggered
// away from tenant-deletion-expiry (03:00), grandfather expiry (03:30), the Stripe webhook purge (04:00) and the
// 07:00/09:00 jobs. Each category is its own memoized step: if the process dies mid-run, Inngest replays finished steps
// from their stored results and re-runs only the interrupted one, which resumes from whatever rows are still past the
// cutoff (every category is idempotent and batch-bounded). A category failure is caught INSIDE its step and recorded
// on the run row, so one failing category never aborts or masks the others.
// Also runnable on demand: send event "retention/sweep.requested.v1" with { dryRun: true } to report what WOULD be purged.
export const dataRetentionSweep = inngest.createFunction(
  {
    id: "data-retention-sweep",
    name: "Data retention sweep (SRS 5.15.1)",
    triggers: [{ cron: "TZ=UTC 15 5 * * *" }, { event: "retention/sweep.requested.v1" }],
    concurrency: { limit: 1 },
    retries: 2,
  },
  async ({ event, step }) => {
    const dryRun = (event as { data?: { dryRun?: unknown } } | undefined)?.data?.dryRun === true;
    const trigger = dryRun ? "event-dry-run" : event?.name === "retention/sweep.requested.v1" ? "event" : "cron";
    const runId = await step.run("claim-run", () => startRetentionRun({ dryRun, trigger }));
    if (!runId) return { skipped: "another sweep is running" };
    const results: CategoryResult[] = [];
    for (const category of RETENTION_CATEGORIES) {
      results.push(await step.run(`sweep-${category}`, () => runRetentionCategory(category, { dryRun })));
    }
    const status = await step.run("finish-run", () => finishRetentionRun(runId, results, { dryRun }));
    return { runId, status, counts: Object.fromEntries(results.map((r) => [r.category, r.count])) };
  },
);
