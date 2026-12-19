import type { Prisma } from "@prisma/client";
import { PURGEABLE_FOLDERS } from "./image-folders";

type Tx = Prisma.TransactionClient;

/**
 * Is this image URL still used by ANYTHING of the tenant's (any version of any section, the SEO image, theme, case studies, products, categories)?
 * Replacing an image on one editor must not free or destroy a file another editor, an older (revertable) version or another module still points at.
 */
export async function isImageReferenced(tx: Tx, tenantId: string, url: string): Promise<boolean> {
  const like = `%${url.replace(/[\%_]/g, "\$&")}%`;
  const rows = await tx.$queryRaw<{ used: boolean }[]>`
    SELECT (
      EXISTS (SELECT 1 FROM "SectionContent" WHERE "tenantId" = ${tenantId} AND ("imageUrl" = ${url} OR "body" LIKE ${like} OR "style" #>> '{background,imageUrl}' = ${url}))
      OR EXISTS (SELECT 1 FROM "PageConfig" WHERE "tenantId" = ${tenantId} AND "ogImage" = ${url})
      OR EXISTS (SELECT 1 FROM "TenantTheme" WHERE "tenantId" = ${tenantId} AND ("logoUrl" = ${url} OR "faviconUrl" = ${url}))
      OR EXISTS (SELECT 1 FROM "CaseStudy" WHERE "tenantId" = ${tenantId} AND ("beforeImageUrl" = ${url} OR "afterImageUrl" = ${url} OR "farmerAvatarUrl" = ${url}))
      OR EXISTS (SELECT 1 FROM "Product" WHERE "tenantId" = ${tenantId} AND ${url} = ANY("images"))
      OR EXISTS (SELECT 1 FROM "Category" WHERE "tenantId" = ${tenantId} AND "image" = ${url})
    ) AS used`;
  return rows[0]?.used === true;
}

/** The folder segment ("cms", "products", ...) of one of THIS tenant's Cloudinary URLs, or null. */
export function cloudinaryFolderOf(url: string, tenantId: string): string | null {
  const m = /\/agrosphere\/([^/]+)\/([^/]+)\//i.exec(url);
  return m && m[1] === tenantId ? m[2].toLowerCase() : null;
}

/**
 * Of the URLs a save just stopped referencing, the ones that are safe to give back to the quota and delete: uploaded through the CMS (cms / case-studies folders)
 * AND no longer referenced anywhere. Call it INSIDE the same transaction as the save (after the write), so the check sees the new state.
 */
export async function releasableUrls(tx: Tx, tenantId: string, candidates: (string | null | undefined)[]): Promise<string[]> {
  const out: string[] = [];
  for (const url of [...new Set(candidates.filter((u): u is string => !!u))]) {
    const folder = cloudinaryFolderOf(url, tenantId);
    if (!folder || !PURGEABLE_FOLDERS.has(folder)) continue;
    if (!(await isImageReferenced(tx, tenantId, url))) out.push(url);
  }
  return out;
}
