// F-720: trial expiry/suspension is swept hourly, not once a day, so a lapsed trial is cut off within the hour.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PLATFORM_JOBS, maxGapMs } from "../../lib/platform-system";
test("hourly", () => {
  const src = readFileSync(new URL("../../lib/inngest/functions/platform-billing.ts", import.meta.url), "utf8");
  assert.ok(/id: "billing-trial-expiry"[^\n]*cron: "TZ=UTC 45 \* \* \* \*"/.test(src));
  const job = PLATFORM_JOBS.find((j) => j.id === "billing-trial-expiry")!;
  assert.equal(job.schedule, "hourly :45");
  assert.equal(maxGapMs(job.schedule), 150 * 60_000, "the health page expects a run within 2.5 h");
});
