// Pure tests for the notification feed builder. Run: npx tsx tests/superadmin/superadmin-d-notifications.test.mts
import assert from "node:assert/strict";
import { buildNotifications } from "../../lib/platform-notifications-core";

const now = new Date("2026-11-18T12:00:00Z"); // Wednesday
const h = (n: number) => new Date(now.getTime() + n * 3_600_000);
const base = { tickets: [], pending: [], jobs: [] as { id: string; area: string; status: "failing" | "stale" | "healthy" | "never_ran" }[], chainBrokenAt: null as Date | null };

assert.deepEqual(buildNotifications(base, now), [], "no data = no items (no fake counts)");

const t = buildNotifications({ ...base, tickets: [
  { id: "a", subject: "Late", slaBreachAt: h(-1), tenantName: "Acme" },
  { id: "b", subject: "Soon", slaBreachAt: h(1), tenantName: null },
  { id: "c", subject: "Fine", slaBreachAt: h(5), tenantName: "X" },
] }, now);
assert.equal(t.length, 2);
assert.equal(t[0].kind, "sla_breached"); assert.equal(t[0].severity, "critical");
assert.equal(t[1].kind, "sla_at_risk"); assert.match(t[1].detail, /Pre-sales/);

// 5 business days: pending since Wed 2026-11-04 -> 10 business days by 2026-11-18 (overdue); since 2026-11-16 -> 2 (not).
const p = buildNotifications({ ...base, pending: [
  { id: "p1", name: "Old Co", pendingSince: new Date("2026-11-04T09:00:00Z") },
  { id: "p2", name: "New Co", pendingSince: new Date("2026-11-16T09:00:00Z") },
  { id: "p3", name: "Null Co", pendingSince: null },
] }, now);
assert.deepEqual(p.map((x) => x.id), ["app:p1"]);

const j = buildNotifications({ ...base, jobs: [{ id: "billing-grace-suspension", area: "Billing", status: "failing" as const }, { id: "ok-job", area: "X", status: "healthy" as const }] }, now);
assert.equal(j.length, 1);
assert.equal(j[0]?.kind, "job_failing");
assert.equal(buildNotifications({ ...base, jobs: null }, now).length, 0, "unavailable job health is not reported as failing");

assert.equal(buildNotifications({ ...base, chainBrokenAt: h(-10) }, now)[0].kind, "audit_chain_broken");
assert.equal(buildNotifications({ ...base, chainBrokenAt: h(-80) }, now).length, 0, "old break outside the window");

const mix = buildNotifications({ ...base, tickets: [{ id: "b", subject: "s", slaBreachAt: h(1), tenantName: null }], chainBrokenAt: h(-1) }, now);
assert.equal(mix[0].severity, "critical", "critical sorts first");
console.log("superadmin-d-notifications: all assertions passed");
