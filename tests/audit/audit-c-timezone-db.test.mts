// Audit C-006: every timezone the settings route ACCEPTS (isValidTimeZone) must also be understood by Postgres `AT TIME ZONE`, with the SAME
// UTC offset as the JS day math (lib/tz). Otherwise finance/analytics SQL either throws (500) or buckets by a different offset than the windows.
// Run: npx tsx --env-file=.env.local tests/audit/audit-c-timezone-db.test.mts
import assert from "node:assert/strict";
import { prisma } from "../../lib/prisma";
import { isValidTimeZone } from "../../lib/tz";

const candidates = [
  ...(Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone"),
  "UTC", "GMT", "EST", "est", "MST", "HST", "asia/karachi", "Etc/GMT+5", "Etc/UTC", "+05:00", "-08:00", "+0530", "+05", "Z", "utc", "America/Ciudad_Juarez", "Asia/Calcutta", "Europe/Kyiv",
];
const accepted = [...new Set(candidates)].filter((t) => isValidTimeZone(t));
const instant = new Date("2026-07-01T12:00:00Z");
const bad: string[] = [];
const js = (tz: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(instant).filter((x) => x.type !== "literal").map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
};
for (const tz of accepted) {
  try {
    const r = await prisma.$queryRaw<{ s: string }[]>`SELECT to_char((${instant}::timestamp AT TIME ZONE 'UTC') AT TIME ZONE ${tz}::text, 'YYYY-MM-DD HH24:MI:SS') AS s`;
    if (r[0].s !== js(tz)) bad.push(`${tz}: postgres ${r[0].s} != js ${js(tz)}`);
  } catch (e) {
    bad.push(`${tz}: postgres error ${String((e as Error).message).split("\n").pop()?.slice(0, 80)}`);
  }
}
await prisma.$disconnect();
console.log(`accepted by isValidTimeZone: ${accepted.length}; mismatches: ${bad.length}`);
for (const b of bad) console.log("MISMATCH " + b);
assert.equal(bad.length, 0, "isValidTimeZone accepts zones Postgres reads differently");
console.log("ok - audit-c timezone parity");
