import type { Prisma } from "@prisma/client";
import { isImageDecorative } from "@/lib/cms/style-schema";
import { withTenantContext } from "@/lib/auth-db";

type Tx = Prisma.TransactionClient;

// Module 17.5 (items 5 and 6): non-blocking image warnings for the Publish dialog (17.9 wires it in). Looks at the page's DRAFT rows only (what would go live).
//   missing_alt  - an image with no description that is not marked decorative (imageAlt NULL/empty and style.images.image.decorative is not true: decorative is kept in the style because an empty alt is stored as NULL)
//   small_image  - narrower than the slot's recommended width (needs the stored dimensions; unknown dimensions never warn)
//   heavy_image  - bigger than the recommended byte size
// Never blocks publishing; the caller shows "2 images have no description".

export type ImageWarningCode = "missing_alt" | "small_image" | "heavy_image";
export interface ImageWarning { code: ImageWarningCode; pageKey: string; sectionKey: string; url: string; message: string }
export interface ImageWarningResult { warnings: ImageWarning[]; missingAlt: number; small: number; heavy: number }
export interface ImageRecommendation { minWidth?: number; maxBytes?: number }

/** Gallery items live in the block body JSON ({images:[{image,alt,decorative}]}). Pure: returns the urls of items with no description that are not marked decorative ("1"). */
export function galleryItemsMissingAlt(body: string | null | undefined): string[] {
  if (!body) return [];
  try {
    const o = JSON.parse(body) as { images?: unknown };
    if (!Array.isArray(o.images)) return [];
    const out: string[] = [];
    for (const it of o.images) {
      if (typeof it !== "object" || it === null) continue;
      const r = it as Record<string, unknown>;
      const url = typeof r.image === "string" ? r.image : "";
      const alt = typeof r.alt === "string" ? r.alt.trim() : "";
      if (url && !alt && r.decorative !== "1" && r.decorative !== true) out.push(url);
    }
    return out;
  } catch { return []; }
}

export const DEFAULT_IMAGE_RECOMMENDATION: Required<ImageRecommendation> = { minWidth: 800, maxBytes: 1_500_000 };

export async function getImageWarningsTx(tx: Tx, tenantId: string, pageKey: string, recommended: Record<string, ImageRecommendation> = {}): Promise<ImageWarningResult> {
  const rows = await tx.sectionContent.findMany({
    where: { tenantId, pageKey, publishedAt: null, supersededAt: null, imageUrl: { not: null } },
    select: { sectionKey: true, imageUrl: true, imageAlt: true, style: true },
    orderBy: { sectionKey: "asc" },
  });
  const urls = [...new Set(rows.map((r) => r.imageUrl as string))];
  const assets = urls.length ? await tx.uploadedAsset.findMany({ where: { tenantId, url: { in: urls } }, select: { url: true, width: true, bytes: true } }) : [];
  const byUrl = new Map(assets.map((a) => [a.url, a]));
  const warnings: ImageWarning[] = [];
  const count = { missingAlt: 0, small: 0, heavy: 0 };
  for (const r of rows) {
    const url = r.imageUrl as string;
    const rec = { ...DEFAULT_IMAGE_RECOMMENDATION, ...(recommended[r.sectionKey] ?? {}) };
    const base = { pageKey, sectionKey: r.sectionKey, url };
    if ((r.imageAlt === null || r.imageAlt === undefined || r.imageAlt.trim() === "") && !isImageDecorative(r.style)) {
      count.missingAlt++;
      warnings.push({ ...base, code: "missing_alt", message: "This image has no description." });
    }
    const a = byUrl.get(url);
    if (a?.width != null && a.width < rec.minWidth) {
      count.small++;
      warnings.push({ ...base, code: "small_image", message: `This image is ${a.width}px wide; ${rec.minWidth}px or more is recommended.` });
    }
    if (a && a.bytes > rec.maxBytes) {
      count.heavy++;
      warnings.push({ ...base, code: "heavy_image", message: `This image is ${(a.bytes / 1_000_000).toFixed(1)} MB; under ${(rec.maxBytes / 1_000_000).toFixed(1)} MB is recommended.` });
    }
  }
  // 17.12: gallery images (kept in the block body) need a description or the decorative flag too.
  const galleries = await tx.sectionContent.findMany({
    where: { tenantId, pageKey, publishedAt: null, supersededAt: null, blockType: "gallery" },
    select: { sectionKey: true, body: true },
    orderBy: { sectionKey: "asc" },
  });
  for (const g of galleries) {
    for (const url of galleryItemsMissingAlt(g.body)) {
      count.missingAlt++;
      warnings.push({ pageKey, sectionKey: g.sectionKey, url, code: "missing_alt", message: "This image has no description." });
    }
  }
  return { warnings, ...count };
}

export function getImageWarnings(tenantId: string, pageKey: string, recommended?: Record<string, ImageRecommendation>): Promise<ImageWarningResult> {
  return withTenantContext(tenantId, (tx) => getImageWarningsTx(tx, tenantId, pageKey, recommended));
}
