// Audit C-005: customers from/to filter must use the TENANT-LOCAL calendar day (the picker is rendered in Tenant.timezone).
// Run: npx tsx tests/audit/audit-c-customer-day-bounds.test.mts
import assert from "node:assert/strict";
import { parseCustomerFilters } from "../../lib/customers/shared";

const sp = (q: string) => new URLSearchParams(q);
// UTC default unchanged.
const u = parseCustomerFilters(sp("from=2026-03-05&to=2026-03-05"));
assert.ok(u.ok);
assert.equal(u.filters.from!.toISOString(), "2026-03-05T00:00:00.000Z");
assert.equal(u.filters.to!.toISOString(), "2026-03-05T23:59:59.999Z");
// Asia/Karachi (UTC+5, no DST): local 5 March = 4 March 19:00Z .. 5 March 18:59:59.999Z. A customer who joined 23:30 local on the 5th (18:30Z) is INSIDE.
const k = parseCustomerFilters(sp("from=2026-03-05&to=2026-03-05"), "Asia/Karachi");
assert.ok(k.ok);
assert.equal(k.filters.from!.toISOString(), "2026-03-04T19:00:00.000Z");
assert.equal(k.filters.to!.toISOString(), "2026-03-05T18:59:59.999Z");
// America/Los_Angeles across DST end (1 Nov 2026): local 1 Nov is 25 hours long.
const la = parseCustomerFilters(sp("from=2026-11-01&to=2026-11-01"), "America/Los_Angeles");
assert.ok(la.ok);
assert.equal((la.filters.to!.getTime() - la.filters.from!.getTime() + 1) / 3600e3, 25);
// roll-over dates and garbage still rejected
assert.equal(parseCustomerFilters(sp("from=2026-02-31"), "Asia/Karachi").ok, false);
assert.equal(parseCustomerFilters(sp("to=garbage"), "Asia/Karachi").ok, false);
console.log("ok - audit-c customer day bounds");
