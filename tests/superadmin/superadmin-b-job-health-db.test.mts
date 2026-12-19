// Audit B: job health recording (fail-open, throttled) + status classification. Real Neon (platform table JobHealth, test row removed).
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-b-job-health-db.test.mts
import { recordJobOutcome, getJobHealth, jobStatus } from "../../lib/job-health";
import { maxGapMs } from "../../lib/platform-system";

let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };
const { prisma } = await import("../../lib/prisma");
const { withPlatformContext } = await import("../../lib/auth-db");
const id = `sab-test-fn-${Date.now().toString(36)}`;
try {
  await recordJobOutcome(id);
  await recordJobOutcome(id); // throttled: no second ok write inside 60s
  let h = (await getJobHealth())[id];
  check("ok recorded once (throttled)", h?.okCount === 1 && !!h.lastOkAt, JSON.stringify(h));
  check("healthy right after ok", jobStatus(h, 3_600_000) === "healthy");
  await new Promise((r) => setTimeout(r, 20));
  await recordJobOutcome(id, new Error("stripe timeout\nsecond line"));
  h = (await getJobHealth())[id];
  check("error recorded, whitespace-collapsed", h.errorCount === 1 && h.lastError === "Error: stripe timeout second line", h.lastError ?? "");
  check("failing when the last event is an error", jobStatus(h, 3_600_000) === "failing");
  check("stale when overdue vs schedule", jobStatus({ ...h, lastErrorAt: null }, 1000, Date.now() + 5000) === "stale");
  check("event-driven function is never stale", jobStatus({ ...h, lastErrorAt: null }, null, Date.now() + 9e9) === "healthy");
  check("unknown function never_ran", jobStatus(undefined, 1000) === "never_ran");
  check("schedule gaps", maxGapMs("event tenant/deleted") === null && maxGapMs("daily 03:30 UTC") === 26 * 3_600_000 && maxGapMs("hourly :07") === 150 * 60_000 && maxGapMs("every 5 min") === 900_000);
  // fail-open: a DB failure must not throw
  const orig = prisma.$transaction;
  (prisma as unknown as { $transaction: unknown }).$transaction = async () => { throw new Error("neon reset"); };
  let threw = false;
  try { await recordJobOutcome(id + "-x", new Error("e")); } catch { threw = true; }
  (prisma as unknown as { $transaction: unknown }).$transaction = orig;
  check("DB failure while recording never throws (fail-open)", !threw);
} finally {
  await withPlatformContext((tx) => tx.$executeRaw`DELETE FROM "JobHealth" WHERE "functionId" LIKE 'sab-test-fn-%'`).catch(() => undefined);
  await prisma.$disconnect();
}
if (failed) { console.error(`${failed} FAILED`); process.exit(1); }
console.log("all passed");
