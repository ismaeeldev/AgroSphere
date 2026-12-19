// F-817: failing money / lifecycle / retention jobs raise one staff e-mail per 6 hours; other jobs and event jobs outside those areas do not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shouldAlertJobFailure, ALERT_EVERY_MS } from "../../lib/job-health";
const jobs = [
  { id: "billing-grace-suspension", area: "Billing" }, { id: "tenant-deletion-expiry", area: "Lifecycle" }, { id: "data-retention-sweep", area: "Retention" },
  { id: "synthetic-checks", area: "Observability" }, { id: "notification-outbox-retry", area: "Email" },
];
test("decision", () => {
  const now = Date.now();
  assert.equal(shouldAlertJobFailure("billing-grace-suspension", null, now, jobs), true, "first failure");
  assert.equal(shouldAlertJobFailure("billing-grace-suspension", new Date(now - 3_600_000), now, jobs), false, "already alerted within 6 h");
  assert.equal(shouldAlertJobFailure("billing-grace-suspension", new Date(now - ALERT_EVERY_MS - 1), now, jobs), true, "still failing 6 h later");
  assert.equal(shouldAlertJobFailure("inngest-app-billing-grace-suspension", null, now, jobs), true, "prefixed function id");
  for (const id of ["tenant-deletion-expiry", "data-retention-sweep"]) assert.equal(shouldAlertJobFailure(id, null, now, jobs), true, id);
  for (const id of ["synthetic-checks", "notification-outbox-retry", "unknown-job"]) assert.equal(shouldAlertJobFailure(id, null, now, jobs), false, id);
});
test("alert is sent after the failure is recorded and never throws into the job", () => {
  const s = readFileSync(new URL("../../lib/job-health.ts", import.meta.url), "utf8");
  assert.ok(s.indexOf("ON CONFLICT (\"functionId\") DO UPDATE SET \"lastErrorAt\"") < s.indexOf("sendIncidentStaffAlert({"));
  assert.ok(s.includes(".catch((e) => console.error(\"[job-health] failure alert not sent:\""));
});
