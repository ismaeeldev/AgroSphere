// F-626: job health report for the external monitor; token comparison.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildJobsReport, tokenMatches } from "../../lib/health-jobs";
import { PLATFORM_JOBS, maxGapMs } from "../../lib/platform-system";
test("token matching", () => {
  const t = "x".repeat(32);
  assert.equal(tokenMatches(t, t), true);
  assert.equal(tokenMatches("y".repeat(32), t), false);
  assert.equal(tokenMatches(null, t), false);
  assert.equal(tokenMatches(t, undefined), false);
  assert.equal(tokenMatches("short", "short"), false);
});
test("report flags stale and failing scheduled jobs only", () => {
  const now = Date.now();
  const sched = PLATFORM_JOBS.filter((j) => maxGapMs(j.schedule) !== null);
  assert.ok(sched.length > 3);
  const rows: Record<string, never> = {};
  for (const j of sched) (rows as Record<string, unknown>)[j.id] = { functionId: j.id, lastOkAt: new Date(now - 60_000), lastErrorAt: null, lastError: null, okCount: 5, errorCount: 0 };
  assert.equal(buildJobsReport(rows, now).ok, true);
  const first = sched[0];
  (rows as Record<string, unknown>)[first.id] = { functionId: first.id, lastOkAt: new Date(now - 10 * 86_400_000), lastErrorAt: null, lastError: null, okCount: 1, errorCount: 0 };
  const r = buildJobsReport(rows, now);
  assert.equal(r.ok, false);
  assert.deepEqual(r.problems.map((p) => p.id), [first.id]);
  (rows as Record<string, unknown>)[first.id] = { functionId: first.id, lastOkAt: new Date(now - 60_000), lastErrorAt: new Date(now), lastError: "x", okCount: 1, errorCount: 1 };
  assert.equal(buildJobsReport(rows, now).problems[0].status, "failing");
  assert.equal(buildJobsReport({}, now).ok, true, "never-reported jobs are not an outage");
});
