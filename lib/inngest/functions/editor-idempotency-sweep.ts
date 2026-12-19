import { inngest } from "@/lib/inngest/client";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";

export const EDITOR_IDEMPOTENCY_TTL_HOURS = 24;
const BATCH = 200;
const CONCURRENCY = 6;

// Module 17.1: daily sweep of EditorIdempotency rows older than 24 h. The table has FORCED RLS (tenant_isolation), so each tenant is swept under its
// own tenant context (like cart-purge); the tenants to visit are the live tenants (the app role cannot see EditorIdempotency across tenants, so there is no cross-tenant query). Deletes in batches of 200 by id. Idempotent.
export async function sweepEditorIdempotency(now: Date = new Date(), scope: { tenantId?: string } = {}): Promise<{ deleted: number; tenants: number }> {
  const cutoff = new Date(now.getTime() - EDITOR_IDEMPOTENCY_TTL_HOURS * 3_600_000);
  const tenantIds = scope.tenantId
    ? [scope.tenantId]
    : (await prisma.tenant.findMany({ where: { deletedAt: null }, select: { id: true } })).map((t) => t.id);
  let deleted = 0;
  const sweepTenant = async (tenantId: string) => {
    for (;;) {
      const n = await withTenantContext(tenantId, async (tx) => {
        const rows = await tx.editorIdempotency.findMany({ where: { tenantId, createdAt: { lt: cutoff } }, select: { id: true }, take: BATCH });
        if (rows.length === 0) return 0;
        return (await tx.editorIdempotency.deleteMany({ where: { tenantId, id: { in: rows.map((r) => r.id) } } })).count;
      });
      deleted += n;
      if (n < BATCH) break;
    }
  };
  for (let i = 0; i < tenantIds.length; i += CONCURRENCY) await Promise.all(tenantIds.slice(i, i + CONCURRENCY).map(sweepTenant));
  return { deleted, tenants: tenantIds.length };
}

export const editorIdempotencySweep = inngest.createFunction(
  { id: "editor-idempotency-sweep", name: "Live editor - idempotency key 24h sweep", triggers: [{ cron: "TZ=UTC 40 4 * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => step.run("sweep", () => sweepEditorIdempotency())
);
