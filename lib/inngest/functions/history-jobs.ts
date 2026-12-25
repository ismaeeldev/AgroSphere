import { inngest } from "@/lib/inngest/client";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { compactPageHistory, DISCARD_RELEASE_EVENT, DISCARD_UNDO_WINDOW_SECONDS } from "@/lib/cms/content-service";
import { releaseUnreferencedAssets } from "@/lib/cms/media-service";

const CONCURRENCY = 4;

// Module 17.9 (17.17 s9.8): daily page-history compaction. For every live tenant and every page with PageRevision rows, deletes superseded SectionContent rows that the
// latest 50 revisions do not reference (batches of 200, short page lock per batch, images released through releaseUnreferencedAssets). Idempotent; one tenant failing
// is logged and does not stop the others.
export async function compactAllHistory(scope: { tenantId?: string } = {}): Promise<{ deleted: number; tenants: number; failed: number }> {
  const tenantIds = scope.tenantId ? [scope.tenantId] : (await prisma.tenant.findMany({ where: { deletedAt: null }, select: { id: true } })).map((t) => t.id);
  let deleted = 0;
  let failed = 0;
  const one = async (tenantId: string) => {
    try {
      const pages = await withTenantContext(tenantId, (tx) => tx.pageRevision.findMany({ where: { tenantId }, distinct: ["pageKey"], select: { pageKey: true } }));
      for (const p of pages) deleted += (await compactPageHistory(tenantId, p.pageKey)).deleted;
    } catch (err) {
      failed++;
      console.error("[history-compaction] tenant failed", tenantId, err instanceof Error ? err.name : "error");
    }
  };
  for (let i = 0; i < tenantIds.length; i += CONCURRENCY) await Promise.all(tenantIds.slice(i, i + CONCURRENCY).map(one));
  if (deleted > 0 || failed > 0) console.info("[history-compaction]", JSON.stringify({ deleted, tenants: tenantIds.length, failed }));
  return { deleted, tenants: tenantIds.length, failed };
}

export const historyCompaction = inngest.createFunction(
  { id: "history-compaction", name: "Live editor - page history daily compaction", triggers: [{ cron: "TZ=UTC 50 4 * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => step.run("compact", () => compactAllHistory())
);

// Deferred image release after a discard: waits past the client's undo window, then releases only the URLs nothing references any more.
export const discardedImageRelease = inngest.createFunction(
  { id: "discarded-image-release", name: "Live editor - release images after discard undo window", triggers: [{ event: DISCARD_RELEASE_EVENT }] },
  async ({ event, step }) => {
    await step.sleep("undo-window", `${DISCARD_UNDO_WINDOW_SECONDS + 5}s`);
    const { tenantId, urls } = event.data as { tenantId?: unknown; urls?: unknown };
    if (typeof tenantId !== "string" || !Array.isArray(urls)) return { released: 0 };
    return step.run("release", async () => ({ released: (await releaseUnreferencedAssets(tenantId, urls.filter((u): u is string => typeof u === "string").slice(0, 200))).length }));
  }
);
