import { prisma } from "@/lib/prisma";
import { getPgvectorSize } from "@/lib/platform-analytics-db";
import { AI_COST_KEY_PREFIX } from "@/lib/ai/cost-budget";
import type { KvStore } from "./cache";
import { aiCostPlatformKey, pgvectorSnapshotKey } from "./shared";

// Module 13.2 - hourly snapshot job body. READ-ONLY on the AI counters: plain MGET of ratelimit:ai-cost:{tenantId}:{vendor}:{day}
// for the known Business-tier tenant ids (from the Tenant table, never a Redis SCAN); checkAndReserveAiCostBudget is never
// imported or called. Counters are integer micro-units. Results are cached for the dashboard, which never computes them itself.
const CHUNK = 250;

export async function runPlatformAnalyticsSnapshot(store: KvStore, now: Date = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const tenants = await prisma.tenant.findMany({ where: { plan: "business", deletedAt: null }, select: { id: true } });
  let openai = 0, kindwise = 0;
  for (let i = 0; i < tenants.length; i += CHUNK) {
    const ids = tenants.slice(i, i + CHUNK).map((t) => t.id);
    const keys = [...ids.map((id) => `${AI_COST_KEY_PREFIX}${id}:openai:${day}`), ...ids.map((id) => `${AI_COST_KEY_PREFIX}${id}:kindwise:${day}`)];
    const vals = await store.mget(keys);
    vals.forEach((v, j) => {
      const n = Number(v ?? 0);
      if (!Number.isFinite(n) || n < 0) return;
      if (j < ids.length) openai += n; else kindwise += n;
    });
  }
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  const ttl = Math.max(60, Math.ceil((midnight - now.getTime()) / 1000));
  await store.set(aiCostPlatformKey(day), JSON.stringify({ openaiMicro: openai, kindwiseMicro: kindwise, tenants: tenants.length, computedAt: now.toISOString() }), ttl);
  const size = await getPgvectorSize();
  await store.set(pgvectorSnapshotKey(day), JSON.stringify({ totalBytes: size.totalBytes, approxRows: size.approxRows }), 40 * 86_400);
  return { day, tenants: tenants.length, openaiMicro: openai, kindwiseMicro: kindwise, pgvectorBytes: size.totalBytes };
}
