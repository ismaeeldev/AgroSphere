import { inngest } from "../client";

// AI BYOK maintenance (R-11, R-17, R-19, R-21, R-27): ONE daily job, each part its own memoized step and its own try/catch so one
// failure never masks the others. 03:40 UTC (staggered from the 03:00/03:30 jobs).
//   1. drain the durable ledger spool   2. close unmeasured rows (the reservation stays as the charge)
//   3. roll up detail older than 13 months   4. re-validate company keys   5. stale price table notice for Super Admin
// With AI_BYOK_ENFORCED off the ledger is empty and no company keys exist, so this is a cheap no-op.
export const aiLedgerMaintenance = inngest.createFunction(
  { id: "ai-ledger-maintenance", name: "AI usage ledger and key maintenance", triggers: [{ cron: "TZ=UTC 40 3 * * *" }, { event: "ai/maintenance.requested.v1" }], concurrency: { limit: 1 }, retries: 1 },
  async ({ step }) => {
    const part = async <T>(id: string, fn: () => Promise<T>) => step.run(id, async () => fn().then((r) => ({ ok: true as const, r })).catch((e: Error) => ({ ok: false as const, error: e.name })));
    const spool = await part("drain-spool", async () => (await import("@/lib/ai/byok/ledger")).drainSpool());
    const reconciled = await part("reconcile-unmeasured", async () => (await import("@/lib/ai/byok/ledger")).reconcileUnmeasured());
    const rolled = await part("rollup-13-months", async () => (await import("@/lib/ai/byok/ledger")).rollupOldEvents());
    const keys = await part("revalidate-keys", async () => {
      const { withPlatformContext, withTenantContext } = await import("@/lib/auth-db");
      const { revalidateKey } = await import("@/lib/ai/byok/key-service");
      const tenants = await withPlatformContext((tx) => tx.tenant.findMany({ where: { plan: "business", status: "active", isDemo: false }, select: { id: true }, take: 500 }));
      let checked = 0;
      for (const t of tenants) {
        const rows = await withTenantContext(t.id, (tx) => tx.tenantAiKey.findMany({ where: { tenantId: t.id }, select: { provider: true } }));
        for (const r of rows) {
          await revalidateKey(t.id, r.provider as "openai" | "anthropic" | "kindwise");
          checked++;
        }
      }
      return { checked };
    });
    const price = await part("price-table", async () => {
      const { priceTableStale, PRICE_TABLE_UPDATED } = await import("@/lib/ai/byok/prices");
      const stale = priceTableStale(new Date());
      if (stale) console.error(`[ai-ledger] PRICE TABLE STALE (updated ${PRICE_TABLE_UPDATED}); calls on unverified prices are unmeasured`);
      return { stale };
    });
    return { spool, reconciled, rolled, keys, price };
  },
);
