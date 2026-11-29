import { withTenantContext } from "@/lib/auth-db";
import type { PrismaTransactionClient } from "@/lib/auth-db";
import { resolveStorageCapBytes } from "@/lib/storage-quota";
import { stateConflict } from "@/lib/errors";

// Storage accounting symmetry. Every counted upload goes through recordUploadedAsset (adds to Tenant.storageUsedBytes AND remembers
// the size per URL); every place an entity stops referencing an asset calls releaseAssets (deletes the memory row, subtracts the
// bytes, clamped at 0). A URL with no row (uploaded before UploadedAsset existed, or never counted) releases 0 bytes: older
// uploads cannot be decremented because their size was never stored.

/**
 * Audit C-012: the pre-upload checkStorageQuota is a check-then-act (the Cloudinary upload sits between the check and this write), so N parallel
 * uploads at the cap all passed it. The increment is therefore CONDITIONAL on the cap (one atomic UPDATE ... WHERE used + delta <= cap): the loser is
 * rolled back, its Cloudinary file is destroyed best-effort, and the caller gets a 409 storage_quota_exceeded.
 */

class QuotaRollback extends Error {}

export async function recordUploadedAsset(tenantId: string, url: string, bytes: number): Promise<void> {
  const n = Math.max(0, Math.trunc(bytes) || 0);
  const cap = await resolveStorageCapBytes(tenantId);
  try {
  await withTenantContext(tenantId, async (tx) => {
    const existing = await tx.uploadedAsset.findUnique({ where: { tenantId_url: { tenantId, url } }, select: { bytes: true } });
    // Re-recording the same URL (a retry) must not double count: only the delta is added.
    const delta = n - (existing?.bytes ?? 0);
    await tx.uploadedAsset.upsert({ where: { tenantId_url: { tenantId, url } }, create: { tenantId, url, bytes: n }, update: { bytes: n } });
    if (delta > 0) {
      const capBytes = cap ?? Number.MAX_SAFE_INTEGER;
      const changed = await tx.$executeRaw`UPDATE "Tenant" SET "storageUsedBytes" = "storageUsedBytes" + ${delta}::bigint WHERE "id" = ${tenantId} AND "storageUsedBytes" + ${delta}::bigint <= ${capBytes}::bigint`;
      if (changed === 0) {
        throw new QuotaRollback();
      }
    } else if (delta < 0) await tx.$executeRaw`UPDATE "Tenant" SET "storageUsedBytes" = GREATEST(0, "storageUsedBytes" - ${-delta}::bigint) WHERE "id" = ${tenantId}`;
  });
  } catch (err) {
    if (!(err instanceof QuotaRollback)) throw err;
    // The file is already on Cloudinary but was never counted: remove it so nothing is stored for free.
    void import("@/lib/case-studies/service").then((m) => m.purgeCaseStudyImages(tenantId, [url])).catch(() => undefined);
    throw stateConflict("storage_quota_exceeded", "This tenant's storage plan limit has been reached. Upgrade your plan or remove unused images.", 409);
  }
}

/** Inside an existing tenant transaction: forget these URLs and subtract their recorded bytes. Returns the bytes freed. */
export async function releaseAssetsTx(tx: PrismaTransactionClient, tenantId: string, urls: (string | null | undefined)[]): Promise<number> {
  const list = [...new Set(urls.filter((u): u is string => !!u))];
  if (!list.length) return 0;
  const rows = await tx.uploadedAsset.findMany({ where: { tenantId, url: { in: list } }, select: { id: true, bytes: true } });
  if (!rows.length) return 0;
  const del = await tx.uploadedAsset.deleteMany({ where: { tenantId, id: { in: rows.map((r) => r.id) } } });
  if (del.count !== rows.length) return 0; // a concurrent release already took them
  const freed = rows.reduce((s, r) => s + r.bytes, 0);
  if (freed > 0) await tx.$executeRaw`UPDATE "Tenant" SET "storageUsedBytes" = GREATEST(0, "storageUsedBytes" - ${freed}::bigint) WHERE "id" = ${tenantId}`;
  return freed;
}

export async function releaseAssets(tenantId: string, urls: (string | null | undefined)[]): Promise<number> {
  return withTenantContext(tenantId, (tx) => releaseAssetsTx(tx, tenantId, urls));
}

/** URLs that were referenced before and are not any more. */
export function removedUrls(before: (string | null | undefined)[], after: (string | null | undefined)[]): string[] {
  const keep = new Set(after.filter(Boolean));
  return [...new Set(before.filter((u): u is string => !!u && !keep.has(u)))];
}


/** Remember the size of an upload whose bytes were ALREADY added to the counter (the import engine reserves before it uploads). */
export async function rememberReservedAsset(tenantId: string, url: string, bytes: number): Promise<void> {
  const n = Math.max(0, Math.trunc(bytes) || 0);
  await withTenantContext(tenantId, (tx) => tx.uploadedAsset.upsert({ where: { tenantId_url: { tenantId, url } }, create: { tenantId, url, bytes: n }, update: { bytes: n } }));
}

/** Drop the memory row WITHOUT touching the counter (the caller already returned the bytes itself). */
export async function forgetAssetRow(tenantId: string, url: string): Promise<void> {
  await withTenantContext(tenantId, (tx) => tx.uploadedAsset.deleteMany({ where: { tenantId, url } }));
}
