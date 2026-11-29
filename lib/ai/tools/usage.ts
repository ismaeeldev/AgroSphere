import { withTenantContext } from "@/lib/auth-db";

// Month-to-date cost of the tool-using assistant, summed from ChatMessage.agentMeta.costMicro (written when each answer is saved).
// UTC calendar month, the same boundary as the daily cap's key. Read-only; the dashboard shows it next to the toggle.

export interface AgentMonthlyUsage {
  costUsd: number;
  answers: number;
  /** ISO date the month started (UTC), for the label. */
  since: string;
}

export function utcMonthStart(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export async function getAgentMonthlyUsage(tenantId: string, now: Date = new Date()): Promise<AgentMonthlyUsage> {
  const since = utcMonthStart(now);
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.$queryRaw<Array<{ micro: bigint | null; n: bigint }>>`
      SELECT COALESCE(SUM(("agentMeta"->>'costMicro')::bigint), 0) AS micro, COUNT(*) AS n
      FROM "ChatMessage" m
      JOIN "ChatSession" s ON s.id = m."chatSessionId"
      WHERE s."tenantId" = ${tenantId} AND m."agentMeta" IS NOT NULL AND m."createdAt" >= ${since}`,
  );
  const r = rows[0];
  return { costUsd: Number(r?.micro ?? 0) / 1_000_000, answers: Number(r?.n ?? 0), since: since.toISOString().slice(0, 10) };
}
