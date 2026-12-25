// Super Admin server-render profile: counts Neon round trips and wall time for (1) the guard pipeline every /super-admin request runs,
// (2) the overview data loaders run one after another vs batched with Promise.all, (3) the support queue and audit first page.
// Usage: DEBUG_DB_TRACE=1 npx tsx --env-file=.env.local scripts/superadmin/superadmin-c-ttfb.mts [label]
// Creates (and removes) one throwaway platform_owner + session; read-only otherwise.
import { installCookieJar, jar, createPlatformUser, mkSession, cleanupPlatformUsers } from "../../tests/helpers/superadmin-a.mts";

installCookieJar();
const label = process.argv[2] ?? "run";
const { withTrace } = await import("../../lib/db/trace");
const { generateSecret } = await import("otplib");

const rows: { step: string; wallMs: number; roundTrips: number; connects: number }[] = [];
async function step<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const r = await withTrace(name, fn);
  if (process.env.TTFB_EVENTS && name.startsWith(process.env.TTFB_EVENTS)) console.log(r.scope.events.map((e) => `${e.at}ms +${e.ms} ${e.kind} ${e.sql}`).join(" | "));
  rows.push({ step: name, wallMs: r.wallMs, roundTrips: r.scope.roundTrips, connects: r.scope.connects });
  return r.result;
}

try {
  const owner = await createPlatformUser(["platform_owner"], { mfaSecretPlain: generateSecret() });
  const sess = await mkSession(owner.id, { mfaVerifiedAt: new Date() });
  jar.platform = sess.raw;
  const { guardSuperAdminRoute } = await import("../../lib/guards");
  await step("warm-up (connection + module load)", () => guardSuperAdminRoute(["platform_owner", "platform_staff"]));
  await step("guard pipeline (layout)", () => guardSuperAdminRoute(["platform_owner", "platform_staff"]));

  const d = await import("../../lib/platform-analytics/dashboard");
  const { loadComparison } = await import("../../lib/platform-analytics/compare");
  const loaders: [string, () => Promise<unknown>][] = [
    ["status", d.loadStatusCounts], ["plan tiers", d.loadPlanTiers], ["gmv", d.loadGmv], ["mrr", d.loadMrr], ["mrr by tier", d.loadMrrByTier],
    ["trend 30d", () => d.loadTrend("30d")], ["dormant", d.loadDormant], ["ai usage", d.loadAiUsage], ["pgvector", d.loadPgvector],
    ["leaderboard", () => d.loadLeaderboard("revenue", "30d")], ["nrr", d.loadNrr], ["cohorts", d.loadCohorts], ["comparison", () => loadComparison("30d", "previous")],
  ];
  await step("overview loaders SEQUENTIAL", async () => { for (const [, f] of loaders) await f(); });
  await step("overview loaders Promise.all (what Suspense streaming does)", () => Promise.all(loaders.map(([, f]) => f())));
  for (const [n, f] of loaders) await step(`  loader: ${n}`, f);

  const { listStaffTickets } = await import("../../lib/support/staff-service");
  await step("support queue first page", () => listStaffTickets({}, null, 25));
  const { getPlatformAuditLog } = await import("../../lib/audit/platform-audit-log");
  await step("audit log first page", () => getPlatformAuditLog({}, { cursor: null, limit: 50 }));
} finally {
  await cleanupPlatformUsers().catch(() => undefined);
}
console.log(`\n== ${label} ==`);
console.table(rows);
process.exit(0);
