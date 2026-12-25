import type { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { releaseAssetsTx } from "@/lib/storage-assets";
import { getStorageQuotaStatus } from "@/lib/storage-quota";
import { purgeCaseStudyImages } from "@/lib/case-studies/service";
import { PURGEABLE_FOLDERS } from "./image-folders";
import { cloudinaryFolderOf, releasableUrls } from "./image-references";
import { getImageUsage, isUsedAnywhere, type UsageLocation } from "./image-usage";

// Module 17.5 (server side): the tenant media library (list + delete + "free space from old versions"), the deferred-purge release used by editor callers, and the asset sweep.

type Tx = Prisma.TransactionClient;
export const MEDIA_PAGE_SIZE = 50;
export const SWEEP_MIN_AGE_HOURS = 24;

/** Test seam: replaced by tests so no real Cloudinary call is made. */
export const mediaDeps = { purge: (tenantId: string, urls: string[]) => purgeCaseStudyImages(tenantId, urls) };

export interface MediaItem {
  id: string;
  url: string;
  bytes: number;
  width: number | null;
  height: number | null;
  /** #rrggbb mean colour sampled at upload (null = unknown): the 17.7 contrast check for text over a photo. */
  avgColor: string | null;
  createdAt: string;
  usage: { live: number; draft: number; historyOnly: boolean; other: number; locations: UsageLocation[] };
}
export interface MediaPage { items: MediaItem[]; next: string | null; quota: { usedBytes: number; capBytes: number } }

export class InvalidCursorError extends Error {}

const encodeCursor = (createdAt: Date, id: string) => Buffer.from(`${createdAt.toISOString()}|${id}`).toString("base64url");
function decodeCursor(c: string): { createdAt: Date; id: string } {
  const raw = Buffer.from(c, "base64url").toString("utf8");
  const [iso, id] = raw.split("|");
  const d = new Date(iso ?? "");
  if (!iso || !id || Number.isNaN(d.getTime()) || id.length > 64 || encodeCursor(d, id) !== c) throw new InvalidCursorError();
  return { createdAt: d, id };
}

/** Only the store's own CMS uploads are library material (products/categories/labels live in their own folders and are managed there). */
const cmsUrlPart = (tenantId: string) => `/agrosphere/${tenantId}/cms/`;

export async function listMedia(tenantId: string, opts: { cursor?: string | null; q?: string | null } = {}): Promise<MediaPage> {
  const cur = opts.cursor ? decodeCursor(opts.cursor) : null;
  const q = (opts.q ?? "").trim().slice(0, 80);
  const where: Prisma.UploadedAssetWhereInput = {
    tenantId,
    AND: [
      { url: { contains: cmsUrlPart(tenantId) } },
      ...(q ? [{ url: { contains: q, mode: "insensitive" as const } }] : []),
      ...(cur ? [{ OR: [{ createdAt: { lt: cur.createdAt } }, { createdAt: cur.createdAt, id: { lt: cur.id } }] }] : []),
    ],
  };
  const { rows, usage } = await withTenantContext(tenantId, async (tx) => {
    const rows = await tx.uploadedAsset.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: MEDIA_PAGE_SIZE + 1 });
    const page = rows.slice(0, MEDIA_PAGE_SIZE);
    return { rows, usage: await getImageUsage(tx, tenantId, page.map((r) => r.url)) };
  });
  const page = rows.slice(0, MEDIA_PAGE_SIZE);
  const status = await getStorageQuotaStatus(tenantId, 0);
  return {
    items: page.map((r) => {
      const u = usage.get(r.url);
      return {
        id: r.id,
        url: r.url,
        bytes: r.bytes,
        width: r.width,
        height: r.height,
        avgColor: r.avgColor ?? null,
        createdAt: r.createdAt.toISOString(),
        usage: { live: u?.live ?? 0, draft: u?.draft ?? 0, historyOnly: u?.historyOnly ?? false, other: u?.other ?? 0, locations: u?.locations ?? [] },
      };
    }),
    next: rows.length > MEDIA_PAGE_SIZE ? encodeCursor(page[page.length - 1].createdAt, page[page.length - 1].id) : null,
    quota: { usedBytes: status.usedBytes, capBytes: status.capBytes },
  };
}

export type DeleteMediaResult =
  | { kind: "deleted"; url: string; freedBytes: number }
  | { kind: "not_found" }
  | { kind: "folder_not_deletable" }
  | { kind: "in_use"; historyOnly: boolean; locations: UsageLocation[] };

/** Removes old-version references to a URL (history rows only; live and draft rows are never touched). */
async function scrubHistory(tx: Tx, tenantId: string, url: string): Promise<void> {
  const like = `%${url.replace(/[\\%_]/g, "\\$&")}%`;
  await tx.$executeRaw`UPDATE "SectionContent" SET
      "imageUrl" = CASE WHEN "imageUrl" = ${url} THEN NULL ELSE "imageUrl" END,
      "body" = CASE WHEN "body" LIKE ${like} THEN replace("body", ${url}, '') ELSE "body" END,
      "style" = CASE WHEN "style" #>> '{background,imageUrl}' = ${url} THEN "style" #- '{background,imageUrl}' ELSE "style" END
    WHERE "tenantId" = ${tenantId} AND "publishedAt" IS NOT NULL AND "supersededAt" IS NOT NULL
      AND ("imageUrl" = ${url} OR "body" LIKE ${like} OR "style" #>> '{background,imageUrl}' = ${url})`;
}

/**
 * DELETE /media/:id. The asset id is resolved INSIDE the caller's tenant (RLS + explicit tenantId), so another tenant's id is a 404. Only purgeable CMS folders can be deleted
 * (a product/category/label image belongs to that entity). Deleting needs "used in 0 places"; an image that only old versions use needs `freeHistory` (which removes it from those versions).
 */
export async function deleteMediaAsset(tenantId: string, id: string, opts: { freeHistory?: boolean } = {}): Promise<DeleteMediaResult> {
  const result = await withTenantContext(tenantId, async (tx): Promise<DeleteMediaResult> => {
    const asset = await tx.uploadedAsset.findFirst({ where: { id, tenantId }, select: { url: true } });
    if (!asset) return { kind: "not_found" };
    const folder = cloudinaryFolderOf(asset.url, tenantId);
    if (!folder || !PURGEABLE_FOLDERS.has(folder)) return { kind: "folder_not_deletable" };
    const usage = (await getImageUsage(tx, tenantId, [asset.url])).get(asset.url);
    if (isUsedAnywhere(usage)) {
      if (!(usage!.historyOnly && opts.freeHistory)) return { kind: "in_use", historyOnly: usage!.historyOnly, locations: usage!.locations };
      await scrubHistory(tx, tenantId, asset.url);
    }
    const freedBytes = await releaseAssetsTx(tx, tenantId, [asset.url]);
    return { kind: "deleted", url: asset.url, freedBytes };
  });
  if (result.kind === "deleted") void Promise.resolve(mediaDeps.purge(tenantId, [result.url])).catch(() => undefined);
  return result;
}

/**
 * For editor callers that save with `deferPurge` (17.17 s2.11): after publishPage commits (or the discard window ends), pass every URL the page stopped referencing.
 * Those still referenced anywhere (live, another draft, history, theme...) are kept; the rest are released from the quota and destroyed. Returns the released URLs.
 * Runs its own tenant transaction; call it AFTER the publish commit.
 */
export async function releaseUnreferencedAssets(tenantId: string, candidates: (string | null | undefined)[]): Promise<string[]> {
  const released = await withTenantContext(tenantId, async (tx) => {
    const urls = await releasableUrls(tx, tenantId, candidates);
    await releaseAssetsTx(tx, tenantId, urls);
    return urls;
  });
  if (released.length) void Promise.resolve(mediaDeps.purge(tenantId, released)).catch(() => undefined);
  return released;
}

const SWEEP_BATCH = 200;
const SWEEP_MAX_SCANNED_PER_TENANT = 5000;

/** Daily asset sweep body for ONE tenant: unreferenced (anywhere), older than 24 h, in a purgeable folder. Returns the number deleted. */
export async function sweepTenantAssets(tenantId: string, now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - SWEEP_MIN_AGE_HOURS * 3_600_000);
  let after = "";
  let scanned = 0;
  let deleted = 0;
  while (scanned < SWEEP_MAX_SCANNED_PER_TENANT) {
    const gone = await withTenantContext(tenantId, async (tx) => {
      const rows = await tx.uploadedAsset.findMany({ where: { tenantId, createdAt: { lt: cutoff }, id: { gt: after } }, orderBy: { id: "asc" }, take: SWEEP_BATCH, select: { id: true, url: true } });
      if (!rows.length) return { n: -1, last: after, urls: [] as string[] };
      const eligible = rows.filter((r) => {
        const f = cloudinaryFolderOf(r.url, tenantId);
        return !!f && PURGEABLE_FOLDERS.has(f);
      });
      const usage = await getImageUsage(tx, tenantId, eligible.map((r) => r.url));
      const unused = eligible.filter((r) => !isUsedAnywhere(usage.get(r.url))).map((r) => r.url);
      await releaseAssetsTx(tx, tenantId, unused);
      return { n: rows.length, last: rows[rows.length - 1].id, urls: unused };
    });
    if (gone.n < 0) break;
    scanned += gone.n;
    after = gone.last;
    if (gone.urls.length) {
      deleted += gone.urls.length;
      await Promise.resolve(mediaDeps.purge(tenantId, gone.urls)).catch(() => undefined);
    }
    if (gone.n < SWEEP_BATCH) break;
  }
  return deleted;
}
