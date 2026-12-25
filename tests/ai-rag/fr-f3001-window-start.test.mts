// F-3001: tenant-local day/month start instants (used by the Redis-down ledger fallback) and the fallback checks the monthly limits.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tzDayStart, tzMonthStart } from "../../lib/ai/byok/windows";
test("UTC day and month start", () => {
  const now = new Date("2026-11-18T12:34:00Z");
  assert.equal(tzDayStart(now, "UTC").toISOString(), "2026-11-18T00:00:00.000Z");
  assert.equal(tzMonthStart(now, "UTC").toISOString(), "2026-11-01T00:00:00.000Z");
});
test("Asia/Karachi (UTC+5): the local day started at 19:00 UTC the day before", () => {
  const now = new Date("2026-11-18T12:34:00Z"); // 17:34 local on the 18th
  assert.equal(tzDayStart(now, "Asia/Karachi").toISOString(), "2026-11-17T19:00:00.000Z");
  assert.equal(tzMonthStart(now, "Asia/Karachi").toISOString(), "2026-10-31T19:00:00.000Z");
});
test("early local morning still resolves to the right local day", () => {
  const now = new Date("2026-11-18T21:00:00Z"); // 02:00 local on the 19th
  assert.equal(tzDayStart(now, "Asia/Karachi").toISOString(), "2026-11-18T19:00:00.000Z");
});
test("the Redis-down branch checks monthly windows", () => {
  const g = readFileSync(new URL("../../lib/ai/byok/gate.ts", import.meta.url), "utf8");
  assert.ok(g.includes("tzMonthStart(now, tz)") && g.includes("s.monthlyMessages !== null && usedMonth.messages + 1 > s.monthlyMessages"));
});
