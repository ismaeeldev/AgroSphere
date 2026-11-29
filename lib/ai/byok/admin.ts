// Super Admin read model (R-29, R-36, R-37): trial settings, platform-key pool alerts, price table status, and per-tenant usage TOTALS.
// Reads the ledger in platform context (policy tenant_or_platform). It never touches TenantAiKey: no key material or key status here.
import { withPlatformContext } from "@/lib/auth-db";
import { getTrialSettings, type TrialSettings } from "./trial-settings";
import { PRICE_TABLE, PRICE_TABLE_UPDATED, priceTableStale } from "./prices";
import { masterKeyHealthy } from "./key-crypto";
import { byokEnforced } from "@/lib/ai/keys";

export interface PoolAlert {
  key: string;
  label: string;
  used: number;
  limit: number;
  percent: number;
  level: "ok" | "warn70" | "warn90";
}
export const alertLevel = (used: number, limit: number): PoolAlert["level"] => {
  if (limit <= 0) return used > 0 ? "warn90" : "ok";
  const p = (used / limit) * 100;
  return p >= 90 ? "warn90" : p >= 70 ? "warn70" : "ok";
};
const alert = (key: string, label: string, used: number, limit: number): PoolAlert => ({ key, label, used, limit, percent: limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : used > 0 ? 100 : 0, level: alertLevel(used, limit) });

export interface AdminTenantUsage {
  tenantId: string;
  name: string;
  plan: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costMicro: number;
  unmeasured: number;
  trialCalls: number;
}

export async function loadAdminAiOverview(now = new Date()) {
  const settings = await getTrialSettings();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const { tenants, trialToday, diagUsed } = await withPlatformContext(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ tenantId: string; name: string; plan: string; calls: number; inTok: bigint; outTok: bigint; cost: bigint; unm: number; trialCalls: number }>>`
      SELECT e."tenantId", t."name", t."plan"::text AS plan, COUNT(*)::int AS calls, COALESCE(SUM(e."inputTokens"),0)::bigint AS "inTok",
             COALESCE(SUM(e."outputTokens"),0)::bigint AS "outTok",
             COALESCE(SUM(CASE WHEN e."status" = 'unmeasured' THEN 0 ELSE e."costMicro" END),0)::bigint AS cost,
             (COUNT(*) FILTER (WHERE e."status" = 'unmeasured'))::int AS unm,
             (COUNT(*) FILTER (WHERE e."keySource" = 'trial'))::int AS "trialCalls"
      FROM "AiUsageEvent" e JOIN "Tenant" t ON t."id" = e."tenantId"
      WHERE e."createdAt" >= ${monthStart} AND e."keySource" <> 'demo'
      GROUP BY e."tenantId", t."name", t."plan" ORDER BY cost DESC LIMIT 200`;
    const trial = await tx.aiUsageEvent.count({ where: { keySource: "trial", feature: { in: ["chat", "tools"] }, status: { not: "failed" }, createdAt: { gte: dayStart } } });
    const diag = await tx.tenantAiTrialUsage.aggregate({ _sum: { diagnosesUsed: true } });
    return { tenants: rows, trialToday: trial, diagUsed: diag._sum.diagnosesUsed ?? 0 };
  });
  const alerts: PoolAlert[] = [alert("ceiling", "Free-trial messages today (all companies)", trialToday, settings.globalDailyCeiling)];
  const usage: AdminTenantUsage[] = tenants.map((r) => ({ tenantId: r.tenantId, name: r.name, plan: r.plan, calls: r.calls, inputTokens: Number(r.inTok), outputTokens: Number(r.outTok), costMicro: Number(r.cost), unmeasured: r.unm, trialCalls: r.trialCalls }));
  return {
    flagOn: byokEnforced(),
    masterKeyHealthy: masterKeyHealthy(),
    settings: { ...settings, transitionAt: settings.transitionAt ? settings.transitionAt.toISOString() : null } as Omit<TrialSettings, "transitionAt"> & { transitionAt: string | null },
    alerts,
    trialDiagnosesUsed: diagUsed,
    price: { updated: PRICE_TABLE_UPDATED, stale: priceTableStale(now), entries: Object.entries(PRICE_TABLE).map(([k, v]) => ({ model: k, verified: v.verified, verifiedOn: v.verifiedOn, source: v.source })) },
    usage,
  };
}
