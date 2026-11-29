import { inngest } from "@/lib/inngest/client";
import { RESTOCK_EVENT } from "@/lib/stock-watch/crossing";
import { expireStaleStockWatchesAllTenants, listProductsWithPendingWatchers, notifyStockWatchers } from "@/lib/stock-watch/notify";
import { listRecoveryTenantIds, runCartRecoveryForTenant } from "@/lib/cart-recovery/recover";

// Module 12.5 - back-in-stock fan-out (event-driven, retried) + 10-minute sweep safety net + hourly cart recovery.
export const stockWatchNotify = inngest.createFunction(
  { id: "stock-watch-notify", name: "Back in stock - notify watchers", triggers: [{ event: RESTOCK_EVENT }], retries: 4, concurrency: { limit: 5 } },
  async ({ event, step }) => {
    const { tenantId, productId } = event.data as { tenantId: string; productId: string };
    // Audit C-015: throw INSIDE the step so Inngest really re-runs it (a memoized step result would just be re-thrown on every retry).
    return step.run("notify", async () => {
      const res = await notifyStockWatchers(tenantId, productId);
      if (res.failed > 0) throw new Error(`back-in-stock: ${res.failed} send(s) failed; retrying`);
      return res;
    });
  }
);

export const stockWatchSweep = inngest.createFunction(
  { id: "stock-watch-sweep", name: "Back in stock - sweep", triggers: [{ cron: "TZ=UTC */10 * * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => {
    const pending = await step.run("list", () => listProductsWithPendingWatchers());
    let failedProducts = 0;
    for (const p of pending) {
      try {
        await step.run(`n-${p.productId}`, () => notifyStockWatchers(p.tenantId, p.productId));
      } catch (err) {
        // Isolate: one product/tenant failing must not block the rest; the next sweep retries it.
        failedProducts += 1;
        console.error("[stock-watch] sweep notify failed", err instanceof Error ? err.message : err);
      }
    }
    return { products: pending.length, failedProducts };
  }
);

export const stockWatchExpire = inngest.createFunction(
  { id: "stock-watch-expire", name: "Back in stock - expire old watches", triggers: [{ cron: "TZ=UTC 40 3 * * *" }], concurrency: { limit: 1 }, retries: 2 },
  async ({ step }) => ({ removed: await step.run("expire", () => expireStaleStockWatchesAllTenants()) })
);

export const abandonedCartRecovery = inngest.createFunction(
  { id: "abandoned-cart-recovery", name: "Abandoned cart - reminders", triggers: [{ cron: "TZ=UTC 17 * * * *" }], concurrency: { limit: 1 }, retries: 3 },
  async ({ step }) => {
    const ids = await step.run("list-tenants", () => listRecoveryTenantIds());
    const results: Record<string, unknown> = {};
    for (const id of ids) {
      try {
        results[id] = await step.run(`recover-${id}`, () => runCartRecoveryForTenant(id));
      } catch (err) {
        // Per-tenant isolation: one failing tenant must not skip the others (the next hourly run retries it).
        results[id] = { error: true };
        console.error("[cart-recovery] tenant run failed", err instanceof Error ? err.message : err);
      }
    }
    return { tenants: ids.length, results };
  }
);
