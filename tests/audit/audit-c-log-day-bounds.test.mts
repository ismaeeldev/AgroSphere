// Audit C-011: audit-log and diagnosis-log from/to filters use the TENANT-LOCAL day (was UTC). Run: npx tsx tests/audit/audit-c-log-day-bounds.test.mts
import assert from "node:assert/strict";
import { parseAuditQuery } from "../../lib/audit/shared";
import { parseLogFilters } from "../../lib/diagnosis/log-filters";

const sp = (q: string) => new URLSearchParams(q);
// UTC default unchanged (platform audit relies on it)
const au = parseAuditQuery(sp("from=2026-03-05&to=2026-03-05"));
assert.ok(au.ok);
assert.equal(au.filters.dateFrom!.toISOString(), "2026-03-05T00:00:00.000Z");
assert.equal(au.filters.dateTo!.toISOString(), "2026-03-05T23:59:59.999Z");
const ak = parseAuditQuery(sp("from=2026-03-05&to=2026-03-05"), "Asia/Karachi");
assert.ok(ak.ok);
assert.equal(ak.filters.dateFrom!.toISOString(), "2026-03-04T19:00:00.000Z");
assert.equal(ak.filters.dateTo!.toISOString(), "2026-03-05T18:59:59.999Z");
const al = parseAuditQuery(sp("from=2026-11-01&to=2026-11-01"), "America/Los_Angeles");
assert.ok(al.ok);
assert.equal((al.filters.dateTo!.getTime() - al.filters.dateFrom!.getTime() + 1) / 3600e3, 25);
assert.equal(parseAuditQuery(sp("from=2026-02-31"), "Asia/Karachi").ok, false);

const d0 = parseLogFilters(sp("from=2026-03-05&to=2026-03-05"));
assert.equal(d0.from!.toISOString(), "2026-03-05T00:00:00.000Z");
assert.equal(d0.toExclusive!.toISOString(), "2026-03-06T00:00:00.000Z");
const dk = parseLogFilters(sp("from=2026-03-05&to=2026-03-05"), "Asia/Karachi");
assert.equal(dk.from!.toISOString(), "2026-03-04T19:00:00.000Z");
assert.equal(dk.toExclusive!.toISOString(), "2026-03-05T19:00:00.000Z");
const dl = parseLogFilters(sp("from=2026-11-01&to=2026-11-01"), "America/Los_Angeles");
assert.equal((dl.toExclusive!.getTime() - dl.from!.getTime()) / 3600e3, 25);
assert.equal(parseLogFilters(sp("from=2026-02-31"), "Asia/Karachi").from, null);
console.log("ok - audit-c log day bounds");
