import { inngest } from "@/lib/inngest/client";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";

const CONCURRENCY = 6;

// Module 17 / 17.13: daily sweep of expired PageRedirect rows (90-day retention of a retired slug). PageRedirect has FORCED RLS, so each live tenant is swept
// under its own tenant context (same shape as editor-idempotency-sweep). Idempotent.
export async function sweepExpiredPageRedirects(now: Date = new Date(), scope: { tenantId?: string } = {}): Promise<{ deleted: number; tenants: number }> {
  const tenantIds = scope.tenantId ? [scope.tenantId] : (await prisma.tenant.findMany({ where: { deletedAt: null }, select: { id: true } })).map((t) => t.id);
  let deleted = 0;
  const one = async (tenantId: string) => {
    deleted += (await withTenantContext(tenantId, (tx) => tx.pageRedirect.deleteMany({ where: { tenantId, expiresAt: { lt: now } } }))).count;
  };
  for (let i = 0; i < tenantIds.length; i += CONCURRENCY) await Promise.all(tenantIds.slice(i, i + CONCURRENCY).map(one));
  return { deleted, tenants: tenantIds.length };
}

export const customPageRedirectSweep = inngest.createFunction(
  { id: "custom-page-redirect-sweep", name: "Custom pages - expired slug redirect sweep", triggers: [{ cron: "TZ=UTC 50 4 * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => step.run("sweep", () => sweepExpiredPageRedirects())
);
