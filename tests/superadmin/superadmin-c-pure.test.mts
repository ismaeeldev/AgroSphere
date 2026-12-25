// Super Admin audit C - pure/static checks (no DB): KPI helpers + definitions, announcement validation fuzz, SLA business-hours clock,
// ticket lifecycle, ticket input fuzz, CSV formula injection, internal-note isolation, XSS-safe thread rendering.
// Run: npx tsx tests/superadmin/superadmin-c-pure.test.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { arrFromMrr, churnRatePct, isPartialBucket, KPI_DEFINITIONS, periodDelta } from "../../lib/platform-analytics/kpis";
import { announcementSchema, isLive, sortBySeverity } from "../../lib/platform-settings/announcements";
import { alignToBusinessTime, businessMsBetween, computeBusinessHoursDeadline, getSlaState } from "../../lib/support/business-hours";
import { canTransition, STAFF_TRANSITIONS } from "../../lib/support/state-machine";
import { parseReply, parseTicketInput, priorityForPlan } from "../../lib/support/shared";
import { escapeCsvCell } from "../../lib/csv";
import { cleanSubject, maskEmail } from "../../lib/email-log";
import { envHealth } from "../../lib/platform-settings/env-health";
import { getModerationSla } from "../../lib/moderation/queue";
import { getModerationSla } from "../../lib/moderation/queue";
import { computeNrr } from "../../lib/billing/mrr-snapshot";

let n = 0;
const ok = (m: string) => { n++; console.log(`ok - ${m}`); };
const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");

// ---- KPI helpers ----
assert.equal(arrFromMrr(12345), 148140); ok("ARR = MRR x 12");
assert.deepEqual(periodDelta(5, 0), { pct: null, abs: 5, direction: "up", basis: "zero_base" });
assert.deepEqual(periodDelta(0, 0), { pct: null, abs: 0, direction: "flat", basis: "zero_base" });
assert.equal(periodDelta(150, 100).pct, 50);
assert.equal(periodDelta(-50, -100).pct, 50, "negative base measured against |base|");
assert.equal(periodDelta(50, 100).direction, "down");
assert.equal(periodDelta(Number.NaN, 1).basis, "no_data");
assert.equal(periodDelta(Infinity, 1).basis, "no_data");
ok("period delta: zero / negative / NaN bases never produce Infinity or NaN");
assert.equal(churnRatePct(2, 40), 5); assert.equal(churnRatePct(1, 0), null); assert.equal(churnRatePct(9, 3), 100);
ok("churn rate guards a zero base and clamps");
assert.equal(isPartialBucket(new Date("2026-11-17T00:00:00Z"), "day", new Date("2026-11-17T10:00:00Z")), true);
assert.equal(isPartialBucket(new Date("2026-11-16T00:00:00Z"), "day", new Date("2026-11-17T10:00:00Z")), false);
assert.equal(isPartialBucket(new Date("2026-11-01T00:00:00Z"), "month", new Date("2026-11-30T23:59:59Z")), true);
assert.equal(isPartialBucket(new Date("2026-11-01T00:00:00Z"), "month", new Date("2026-12-01T00:00:00Z")), false);
ok("partial bucket detection (day / month, boundaries)");
for (const [k, d] of Object.entries(KPI_DEFINITIONS)) assert.ok(d.label && d.definition.length > 20 && d.population && d.period, `definition ${k}`);
for (const k of ["mrr", "arr", "churn", "net_revenue_retention", "plan_mix", "gmv", "dormant", "leaderboard", "ai_cost", "pgvector_size", "cohort_retention"]) assert.ok(k in KPI_DEFINITIONS);
ok("every KPI has a complete definition");

// ---- NRR ----
const nb = [{ tenantRef: "a", mrrMinor: 1000 }, { tenantRef: "b", mrrMinor: 2000 }, { tenantRef: "c", mrrMinor: 1000 }];
const nrr = computeNrr(nb, [{ tenantRef: "a", mrrMinor: 2000 }, { tenantRef: "b", mrrMinor: 1000 }, { tenantRef: "z", mrrMinor: 9999 }]); // c churned, a expanded, b contracted, z new
assert.equal(nrr.nrrPct, 75); assert.equal(nrr.grossRetentionPct, 50); assert.equal(nrr.retainedMrrMinor, 3000);
assert.equal(computeNrr([], [{ tenantRef: "a", mrrMinor: 5 }]).nrrPct, null, "empty base -> null, never NaN");
assert.equal(computeNrr([{ tenantRef: "a", mrrMinor: 0 }], []).nrrPct, null);
ok("NRR/GRR: expansion, contraction, churn and new tenants handled; empty base is null");

// ---- announcements fuzz ----
const base = { title: "Maintenance", body: "Planned", severity: "info", startDate: "2030-11-20T00:00:00Z", endDate: "2030-11-21T00:00:00Z" };
assert.ok(announcementSchema.safeParse(base).success);
const bad: [string, unknown][] = [
  ["empty title", { ...base, title: "" }], ["81 char title", { ...base, title: "a".repeat(81) }], ["whitespace title", { ...base, title: "   " }],
  ["script title", { ...base, title: "<script>alert(1)</script>" }], ["html body", { ...base, body: "<img src=x onerror=alert(1)>" }],
  ["control chars", { ...base, body: "a\u0007b" }], ["bad severity", { ...base, severity: "fatal" }], ["number severity", { ...base, severity: 1 }],
  ["bad plan", { ...base, targetPlan: "enterprise" }], ["null date", { ...base, startDate: null }], ["zero date", { ...base, startDate: 0 }],
  ["true date", { ...base, endDate: true }], ["garbage date", { ...base, endDate: "soon" }], ["end before start", { ...base, endDate: "2030-11-19T00:00:00Z" }], ["end in the past", { ...base, startDate: "2020-01-01T00:00:00Z", endDate: "2020-01-02T00:00:00Z" }], ["81 emoji title", { ...base, title: "🌱".repeat(81) }],
  ["end == start", { ...base, endDate: base.startDate }], ["array title", { ...base, title: ["a"] }], ["object body", { ...base, body: {} }], ["null body", { ...base, body: null }],
];
for (const [name, v] of bad) assert.equal(announcementSchema.safeParse(v).success, false, name);
const good = announcementSchema.safeParse({ ...base, title: "مرحبا 🌱 تنبيه", isActive: false, createdById: "evil", id: "x", targetPlan: null });
assert.ok(good.success);
assert.ok(announcementSchema.safeParse({ ...base, title: "🌱".repeat(80) }).success, "80 visible emoji accepted");
assert.equal((good.data as Record<string, unknown>).createdById, undefined, "mass assignment stripped");
assert.equal((good.data as Record<string, unknown>).id, undefined);
assert.ok(announcementSchema.safeParse({ ...base, title: "a".repeat(80), body: "'; DROP TABLE x;--  {{7*7}} ${x}" }).success, "SQL/template text is data, stored inert");
ok("announcement validation fuzz (80-char title, window, severity, plan, dates, HTML, control chars, mass assignment)");
const A = { isActive: true, startDate: new Date("2026-11-20T00:00:00Z"), endDate: new Date("2026-11-21T00:00:00Z"), targetPlan: null as null };
assert.equal(isLive(A, "startup", new Date("2026-11-20T00:00:00Z")), true);
assert.equal(isLive(A, "startup", new Date("2026-11-21T00:00:00Z")), false, "end exclusive");
assert.equal(isLive(A, "startup", new Date("2026-11-19T23:59:59Z")), false);
assert.equal(isLive({ ...A, targetPlan: "business" as never }, "startup", new Date("2026-11-20T01:00:00Z")), false);
assert.equal(isLive({ ...A, isActive: false }, null, new Date("2026-11-20T01:00:00Z")), false);
const st = sortBySeverity([{ severity: "info" as const, createdAt: "2026-01-03" }, { severity: "critical" as const, createdAt: "2026-01-01" }, { severity: "warning" as const, createdAt: "2026-01-02" }, { severity: "critical" as const, createdAt: "2026-01-02" }]);
assert.deepEqual(st.map((x) => `${x.severity}:${x.createdAt}`), ["critical:2026-01-02", "critical:2026-01-01", "warning:2026-01-02", "info:2026-01-03"]);
ok("announcement liveness boundaries + stacking order (critical first, newest first)");
assert.match(read("lib/platform-settings/announcements.ts"), /dismissible: r\.severity !== "critical"/);
assert.match(read("lib/platform-settings/announcements.ts"), /return "not_dismissible"/);
ok("critical announcements are non-dismissible (listing flag + dismiss refusal)");
assert.match(read("lib/platform-settings/announcements.ts"), /take: 100/);
ok("C-02: an older critical is not dropped by newer info rows (fetch 100, sort, then cap 20)");

// ---- SLA clock ----
const fri = new Date("2026-11-20T16:00:00Z");
assert.equal(fri.getUTCDay(), 5);
assert.equal(computeBusinessHoursDeadline(fri, 4).toISOString(), "2026-11-23T12:00:00.000Z", "Fri 16:00 + 4h = Mon 12:00");
assert.equal(alignToBusinessTime(new Date("2026-11-21T10:00:00Z")).toISOString(), "2026-11-23T09:00:00.000Z", "Saturday aligns to Monday 09:00");
assert.equal(alignToBusinessTime(new Date("2026-11-20T17:00:00Z")).toISOString(), "2026-11-23T09:00:00.000Z", "17:00 sharp is closed");
assert.equal(computeBusinessHoursDeadline(new Date("2026-11-16T09:00:00Z"), 24).toISOString(), "2026-11-18T17:00:00.000Z", "24 business hours = 3 working days, ends at close of day 3");
assert.equal(businessMsBetween(new Date("2026-11-20T16:00:00Z"), new Date("2026-11-23T10:00:00Z")), 2 * 3_600_000);
assert.throws(() => computeBusinessHoursDeadline(fri, -1)); assert.throws(() => computeBusinessHoursDeadline(fri, Number.NaN));
const tk = (slaBreachAt: Date | null, status = "open", priority: "normal" | "priority" = "normal") => ({ slaBreachAt, createdAt: new Date("2026-11-16T09:00:00Z"), priority, status });
assert.equal(getSlaState(tk(new Date("2026-11-19T09:00:00Z")), new Date("2026-11-16T10:00:00Z")), "ok");
assert.equal(getSlaState(tk(new Date("2026-11-19T09:00:00Z")), new Date("2026-11-19T08:00:00Z")), "warning");
assert.equal(getSlaState(tk(new Date("2026-11-19T09:00:00Z")), new Date("2026-11-19T09:00:00Z")), "breached");
assert.equal(getSlaState(tk(new Date("2026-11-19T09:00:00Z"), "resolved"), new Date("2026-11-25T09:00:00Z")), "none");
assert.equal(getSlaState(tk(null), new Date()), "none");
assert.equal(priorityForPlan("business"), "priority"); assert.equal(priorityForPlan("standard"), "normal"); assert.equal(priorityForPlan("x"), "normal");
ok("SLA business-hours clock: weekend/after-hours alignment, 24h/4h windows, ok/warning/breached/none, priority by plan");

// ---- lifecycle ----
assert.equal(canTransition("staff", "open", "resolved"), false); assert.equal(canTransition("staff", "resolved", "reopened"), true);
assert.equal(canTransition("staff", "closed", "reopened"), true); assert.equal(canTransition("tenant", "resolved", "reopened"), false);
assert.equal(canTransition("staff", "bogus" as never, "open"), false); assert.deepEqual(STAFF_TRANSITIONS.reopened, ["in_progress"]);
ok("status lifecycle incl. reopened; tenants cannot change status");

// ---- ticket input fuzz ----
const filler = "x".repeat(10);
for (const v of [null, undefined, 5, "x", [], {}, { type: "billing" }, { type: "billing", subject: "ab", body: filler }, { type: "pre_sales", subject: "abc", body: filler },
  { type: "billing", subject: "a".repeat(151), body: filler }, { type: "billing", subject: "abc", body: "x".repeat(5001) }, { type: ["billing"], subject: "abc", body: filler },
  { type: "billing", subject: 7, body: filler }]) assert.equal(parseTicketInput(v).ok, false, String(JSON.stringify(v)).slice(0, 40));
const tp = parseTicketInput({ type: "billing", subject: "Line1\r\nBcc: evil@x.test", body: "<script>alert(1)</script> ' OR 1=1 -- {{7*7}} ‮rtl", priority: "priority", status: "closed", assignedTo: "u" });
assert.ok(tp.ok);
if (tp.ok) { assert.ok(!tp.subject.includes("\n")); assert.equal(Object.keys(tp).sort().join(), "body,ok,subject,type", "priority/status/assignedTo never read"); }
for (const v of [null, {}, { body: "" }, { body: "   " }, { body: 5 }, { body: "x".repeat(5001) }]) assert.equal(parseReply(v).ok, false);
ok("ticket + reply input fuzz (types, lengths, header injection, mass assignment)");

// ---- CSV injection ----
for (const c of ["=cmd|' /C calc'!A0", "+1+1", "-2+3", "@SUM(A1)", "\t=1", "\r=1"]) assert.ok(escapeCsvCell(c).replace(/^"/, "").startsWith("'"), c);
ok("CSV formula injection neutralised");

// ---- XSS / internal notes ----
for (const f of ["components/support/Thread.tsx", "components/platform/support/TicketStaffDetail.tsx", "components/platform/support/TicketQueueClient.tsx"]) assert.ok(!/dangerouslySetInnerHTML|innerHTML/.test(read(f)), f);
ok("ticket text is rendered as text nodes in the admin UI");
assert.match(read("lib/support/tenant-service.ts"), /replies: \{ where: \{ isInternal: false \}/);
assert.ok(!/isInternal: true/.test(read("lib/support/tenant-service.ts")));
assert.match(read("lib/support/staff-service.ts"), /isInternal: true/);
ok("internal notes: tenant query filters isInternal=false; only the staff service writes them");

// ---- email log + env health ----
assert.equal(maskEmail("jane.doe@Example.com"), "j***@example.com");
assert.equal(maskEmail("Jane <jane@x.test>"), "j***@x.test");
assert.equal(maskEmail(["a@x.test", "b@y.test"]), "a***@x.test +1");
for (const v of [null, undefined, 5, "", "no-at-sign", "a@b@c"]) assert.equal(maskEmail(v), "unknown");
assert.equal(cleanSubject("a\r\nBcc: x".repeat(40)).includes("\n"), false);
assert.ok(cleanSubject("x".repeat(500)).length <= 150);
ok("email log masks recipients and single-lines subjects");
const eh = envHealth({ STRIPE_SECRET_KEY: "sk_test_SECRETVALUE", STRIPE_WEBHOOK_SECRET: "whsec_SECRET", RESEND_API_KEY: "  " });
assert.equal(eh.find((r) => r.key === "stripe")?.configured, true);
assert.equal(eh.find((r) => r.key === "resend")?.configured, false, "blank counts as missing");
assert.ok(!JSON.stringify(eh).includes("SECRET"), "env health never carries a value");
ok("env health is booleans only");

// ---- marketing / legal / acceptance / billing-settings input checks ----
const { sectionEditSchema, LIMITS } = await import("../../lib/platform-settings/marketing");
for (const v of [{ headline: "<script>alert(1)</script>" }, { body: "<img src=x onerror=1>" }, { headline: "a\u0000b" }, { headline: "x".repeat(LIMITS.headline + 1) }, { body: "x".repeat(LIMITS.body + 1) }, { headline: 5 }, { headline: ["a"] }, { body: null }, { imageUrl: "http://169.254.169.254/latest/meta-data" }, { isVisible: true }, { tenantId: "t" }, { __proto__: { x: 1 }, order: 1 }]) assert.equal(sectionEditSchema.safeParse(v).success, false, JSON.stringify(v)?.slice(0, 50));
assert.ok(sectionEditSchema.safeParse({ headline: "مرحبا 🌱 '; DROP TABLE x;-- {{7*7}} javascript:alert(1)" }).success, "hostile plain text is stored inert");
assert.ok(!/fetch\(|axios|http\.get/.test(read("lib/platform-settings/marketing.ts") + read("lib/platform-settings/seeds.ts")), "no server-side fetch of admin-supplied URLs (no SSRF surface)");
ok("marketing section input fuzz (HTML, control chars, lengths, types, mass assignment incl. URL fields) and no SSRF surface");
const { parseAcceptanceFilters, acceptancesCsv } = await import("../../lib/platform-settings/legal-acceptance-view");
assert.deepEqual(parseAcceptanceFilters(new URLSearchParams("doc=terms&version=3&page=2")), { doc: "terms", version: 3, page: 2 });
assert.deepEqual(parseAcceptanceFilters(new URLSearchParams("doc=evil&version=-1&page=abc&doc=x")), { doc: undefined, version: undefined, page: 1 });
assert.equal(parseAcceptanceFilters(new URLSearchParams("version=3")).version, undefined, "version without a valid document is ignored");
assert.equal(parseAcceptanceFilters({ doc: ["dpa", "terms"], version: "1; DROP", page: "0" }).version, undefined);
const csv = acceptancesCsv([{ id: "1", acceptedAt: "2026-01-01T00:00:00.000Z", tenantId: "t1", tenantName: "=HYPERLINK(\"http://evil\")", applicant: "+cmd@x.test", versions: { terms: 2, privacy: 1, dpa: null } }]);
assert.ok(csv.includes("'=HYPERLINK") && csv.includes("'+cmd@x.test"), "formula injection neutralised in the acceptance export");
ok("legal acceptance view: filter parsing is strict; CSV export neutralises formulas");
const { MIN_GRACE_DAYS, MAX_GRACE_DAYS, setGracePeriodDays } = await import("../../lib/billing/settings");
for (const d of [0, -1, 0.5, Number.NaN, Infinity, MAX_GRACE_DAYS + 1, MIN_GRACE_DAYS - 1]) await assert.rejects(() => setGracePeriodDays(d, { id: null, name: "t" }), RangeError, String(d));
assert.match(read("lib/billing/settings.ts"), /BILLING_GRACE_PERIOD_EDITED/);
assert.match(read("lib/billing/jobs.ts"), /graceDays: getGracePeriodDays/);
assert.match(read("app/api/super-admin/billing/grace/route.ts"), /requirePlatformOwnerStepUp/);
ok("billing grace setting: bounds enforced, audit row written, dunning job reads the live value, step-up on edit");
assert.match(read("lib/support/staff-service.ts"), /addInternalNote[\s\S]*?isInternal: true \} \}\);\s*await audit/);
assert.ok(!/firstResponseAt/.test(read("lib/support/staff-service.ts").split("export async function addInternalNote")[1] ?? ""), "internal notes never touch firstResponseAt (do not stop the SLA clock)");
ok("internal notes do not stop the SLA clock");

// ---- comparison path ----
const { buildComparison, comparisonCsvRows, parsePreset, parseCompare } = await import("../../lib/platform-analytics/compare");
const { comparisonFor, resolveRange } = await import("../../components/platform/ui/date-range");
const nowC = new Date("2026-11-20T10:00:00Z");
const rc = resolveRange("30d", "previous", nowC);
assert.deepEqual(rc.range, { from: "2026-10-22", to: "2026-11-20" });
assert.deepEqual(rc.compare, { from: "2026-09-22", to: "2026-10-21" }, "previous = equally long window ending the day before");
assert.deepEqual(comparisonFor({ from: "2024-02-29", to: "2024-03-01" }, "year"), { from: "2023-03-01", to: "2023-03-01" }, "leap day maps without throwing");
const cmp = buildComparison({ signups: 5, churn: 0, gmv: [{ currency: "USD", minor: 12345 }] }, { signups: 0, churn: 2, gmv: [{ currency: "EUR", minor: 100 }] }, rc.range, rc.compare, nowC);
assert.equal(cmp.partial, true, "range ending today is partial");
assert.equal(cmp.rows.find((r) => r.key === "signups")?.delta?.basis, "zero_base");
assert.equal(cmp.rows.find((r) => r.key === "churn")?.delta?.pct, -100);
assert.deepEqual(cmp.rows.filter((r) => r.key.startsWith("gmv")).map((r) => r.key), ["gmv:EUR", "gmv:USD"], "currencies kept separate, sorted, union of both windows");
assert.equal(buildComparison({ signups: 1, churn: 0, gmv: [] }, null, rc.range, null, nowC).rows.every((r) => r.delta === null && r.previous === null), true);
assert.equal(buildComparison({ signups: 1, churn: 0, gmv: [] }, null, { from: "2026-01-01", to: "2026-01-31" }, null, nowC).partial, false);
const cells = comparisonCsvRows(cmp);
assert.deepEqual(cells.find((c) => c[0] === "GMV (USD)"), ["GMV (USD)", "123.45", "0.00", ""], "export cell == on-screen value (minor units / 100)");
assert.equal(cells.find((c) => c[0] === "Signups")?.[3], "", "zero base has no percentage");
assert.equal(parsePreset("evil"), "30d");
assert.equal(parseCompare(["year"]), "none");
ok("comparison path: previous/year windows, zero base, partial flag, currency union, export cells == screen cells, URL param whitelist");

// ---- moderation SLA (1 business day) + step-up on reject ----
const fri5 = new Date("2026-11-20T15:00:00Z");
assert.equal(getModerationSla(fri5, new Date("2026-11-21T15:00:00Z")).state, "ok", "weekend does not age a Friday item");
assert.notEqual(getModerationSla(fri5, new Date("2026-11-27T15:00:00Z")).state, "ok", "a week later is not within SLA");
assert.match(read("lib/moderation/handlers.ts"), /action === "reject"[\s\S]{0,80}enforceStepUp/);
ok("moderation: 1-business-day SLA ignores weekends; reject requires step-up");

console.log(`\n${n} checks passed`);
