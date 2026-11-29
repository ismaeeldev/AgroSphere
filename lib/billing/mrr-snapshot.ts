import { withPlatformContext } from "@/lib/auth-db";

// SA-A-18: PlatformMrrSnapshot has platform-context-only forced RLS, so every statement here runs in the platform context.
const prisma = {
  $executeRaw: (s: TemplateStringsArray, ...v: unknown[]) => withPlatformContext((tx) => tx.$executeRaw(s, ...v)),
  $queryRaw: <T = unknown>(s: TemplateStringsArray, ...v: unknown[]) => withPlatformContext((tx) => tx.$queryRaw<T>(s, ...v)),
};

// Super Admin audit C - MRR history. A daily snapshot of every paying tenant's effective MRR (same population + price rule as
// lib/billing/platform-mrr.ts) so net revenue retention can be computed. History starts at the FIRST snapshot; nothing is back-filled.

export async function runMrrSnapshot(now: Date = new Date()): Promise<{ day: string; rows: number }> {
  const day = now.toISOString().slice(0, 10);
  const rows = await prisma.$executeRaw`
    INSERT INTO "PlatformMrrSnapshot" ("day", "tenantRef", "plan", "mrrMinor")
    SELECT ${day}::date, t."id", t."plan",
           (CASE
              WHEN t."customPriceOverride" IS NOT NULL THEN round(t."customPriceOverride" * 100)
              WHEN t."priceLockedAt" IS NOT NULL AND t."lockedPriceMinor" IS NOT NULL
                   AND t."priceLockedAt" + interval '12 months' > ${now}::timestamp THEN LEAST(t."lockedPriceMinor", round(p."listPrice" * 100))
              ELSE round(p."listPrice" * 100)
            END)::int
    FROM "Tenant" t JOIN "Plan" p ON p."tier" = t."plan"
    WHERE t."status" = 'active' AND t."isDemo" = false AND t."deletedAt" IS NULL
      AND t."stripeSubscriptionId" IS NOT NULL AND t."subscriptionStatus" IS DISTINCT FROM 'trialing' -- F-601: only paying (subscribed) tenants; F-117: a subscription still in its trial pays nothing yet
    ON CONFLICT ("day", "tenantRef") DO UPDATE SET "plan" = EXCLUDED."plan", "mrrMinor" = EXCLUDED."mrrMinor"`;
  return { day, rows: Number(rows) };
}

export interface SnapRow { tenantRef: string; mrrMinor: number }
export interface NrrResult { nrrPct: number | null; grossRetentionPct: number | null; baseMrrMinor: number; retainedMrrMinor: number; baseDay: string | null; currentDay: string | null; sinceFirstSnapshot: boolean }

/** Pure. NRR = MRR today of tenants that paid on the base day / base MRR (includes expansion and contraction, excludes new tenants). GRR caps each tenant at its base MRR. */
export function computeNrr(base: SnapRow[], current: SnapRow[]): Pick<NrrResult, "nrrPct" | "grossRetentionPct" | "baseMrrMinor" | "retainedMrrMinor"> {
  const baseTotal = base.reduce((s, r) => s + r.mrrMinor, 0);
  if (baseTotal <= 0) return { nrrPct: null, grossRetentionPct: null, baseMrrMinor: baseTotal, retainedMrrMinor: 0 };
  const cur = new Map(current.map((r) => [r.tenantRef, r.mrrMinor]));
  let retained = 0, capped = 0;
  for (const b of base) { const c = cur.get(b.tenantRef) ?? 0; retained += c; capped += Math.min(c, b.mrrMinor); }
  const r1 = (x: number) => Math.round(x * 1000) / 10;
  return { nrrPct: r1(retained / baseTotal), grossRetentionPct: r1(capped / baseTotal), baseMrrMinor: baseTotal, retainedMrrMinor: retained };
}

/** NRR over the last `days`. The base is the newest snapshot at or before now-days; if history is shorter, the OLDEST snapshot is used and `sinceFirstSnapshot` is true (label "since <baseDay>"). null when no snapshot pair exists. */
export async function getNrr(days: number, now: Date = new Date()): Promise<NrrResult> {
  const empty: NrrResult = { nrrPct: null, grossRetentionPct: null, baseMrrMinor: 0, retainedMrrMinor: 0, baseDay: null, currentDay: null, sinceFirstSnapshot: false };
  const target = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  const [latest] = await prisma.$queryRaw<{ d: Date | null }[]>`SELECT max("day") AS d FROM "PlatformMrrSnapshot"`;
  if (!latest?.d) return empty;
  const [exact] = await prisma.$queryRaw<{ d: Date | null }[]>`SELECT max("day") AS d FROM "PlatformMrrSnapshot" WHERE "day" <= ${target}::date`;
  const [first] = await prisma.$queryRaw<{ d: Date | null }[]>`SELECT min("day") AS d FROM "PlatformMrrSnapshot"`;
  const baseD = exact?.d ?? first?.d;
  if (!baseD || baseD.getTime() >= latest.d.getTime()) return { ...empty, baseDay: baseD?.toISOString().slice(0, 10) ?? null, currentDay: latest.d.toISOString().slice(0, 10), sinceFirstSnapshot: !exact?.d };
  const [base, current] = await Promise.all([
    prisma.$queryRaw<SnapRow[]>`SELECT "tenantRef", "mrrMinor" FROM "PlatformMrrSnapshot" WHERE "day" = ${baseD}::date`,
    prisma.$queryRaw<SnapRow[]>`SELECT "tenantRef", "mrrMinor" FROM "PlatformMrrSnapshot" WHERE "day" = ${latest.d}::date`,
  ]);
  return { ...computeNrr(base, current), baseDay: baseD.toISOString().slice(0, 10), currentDay: latest.d.toISOString().slice(0, 10), sinceFirstSnapshot: !exact?.d };
}


export interface CohortRow { cohort: string; size: number; stillActive: number; retainedPct: number }
