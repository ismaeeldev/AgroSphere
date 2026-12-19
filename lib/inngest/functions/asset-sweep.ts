import { inngest } from "@/lib/inngest/client";
import { prisma } from "@/lib/prisma";
import { sweepTenantAssets } from "@/lib/cms/media-service";

const CONCURRENCY = 4;

// Module 17.5 (17.17 s2.11, REQUIRED): daily sweep of uploaded assets that nothing references, older than 24 h, in a purgeable folder (cms, case-studies).
// Same shape as editor-idempotency-sweep: UploadedAsset has FORCED RLS, so each live tenant is swept under its own tenant context. Idempotent; a tenant failure is
// logged and does not stop the others.
export async function sweepUnreferencedAssets(now: Date = new Date(), scope: { tenantId?: string } = {}): Promise<{ deleted: number; tenants: number; failed: number }> {
  const tenantIds = scope.tenantId ? [scope.tenantId] : (await prisma.tenant.findMany({ where: { deletedAt: null }, select: { id: true } })).map((t) => t.id);
  let deleted = 0;
  let failed = 0;
  const one = async (tenantId: string) => {
    try {
      deleted += await sweepTenantAssets(tenantId, now);
    } catch (err) {
      failed++;
      console.error("[asset-sweep] tenant failed", tenantId, err instanceof Error ? err.name : "error");
    }
  };
  for (let i = 0; i < tenantIds.length; i += CONCURRENCY) await Promise.all(tenantIds.slice(i, i + CONCURRENCY).map(one));
  if (deleted > 0 || failed > 0) console.info("[asset-sweep]", JSON.stringify({ deleted, tenants: tenantIds.length, failed }));
  return { deleted, tenants: tenantIds.length, failed };
}

export const assetSweep = inngest.createFunction(
  { id: "asset-sweep", name: "Media library - unreferenced asset daily sweep", triggers: [{ cron: "TZ=UTC 20 4 * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => step.run("sweep", () => sweepUnreferencedAssets())
);
