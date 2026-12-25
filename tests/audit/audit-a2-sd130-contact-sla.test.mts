// SD-130 regression: the public contact route stamps slaBreachAt and acknowledges the enquirer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../../app/api/contact/route.ts", import.meta.url), "utf8");
assert.match(src, /"slaBreachAt"/);
assert.match(src, /computeBusinessHoursDeadline\(new Date\(\), SLA_HOURS\.normal\)/);
assert.match(src, /to: email,\s*\n\s*subject: "We received your enquiry"/);
const { computeBusinessHoursDeadline, SLA_HOURS } = await import("../../lib/support/business-hours");
const d = computeBusinessHoursDeadline(new Date("2026-11-16T10:00:00Z"), SLA_HOURS.normal);
assert.ok(d.getTime() > new Date("2026-11-16T10:00:00Z").getTime());
console.log("PASS SD-130 contact SLA");
