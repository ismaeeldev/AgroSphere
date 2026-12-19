import type { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;

// Module 17.5: batched "where is this image used?" for the media library, the delete guard and the asset sweep. image-references.ts answers a boolean per URL with
// 6 queries each; this answers N URLs with 7 queries total (one per table), never a loop of isImageReferenced. Same reference set as isImageReferenced.

export type UsageState = "live" | "draft" | "history";
export interface UsageLocation {
  kind: "section" | "seo" | "theme" | "case-study" | "product" | "category";
  state: UsageState;
  pageKey?: string;
  sectionKey?: string;
  label?: string;
}
export interface ImageUsage {
  url: string;
  live: number;
  draft: number;
  historyOnly: boolean; // referenced by old versions of a section and by nothing else
  other: number; // theme, SEO, case studies, products, categories
  locations: UsageLocation[]; // capped at MAX_LOCATIONS
}
export const MAX_LOCATIONS = 20;
const MAX_URLS = 500;

const stateOf = (publishedAt: Date | null, supersededAt: Date | null): UsageState => (publishedAt === null ? "draft" : supersededAt === null ? "live" : "history");
const escLike = (u: string) => `%${u.replace(/[\%_]/g, "\$&")}%`;

export async function getImageUsage(tx: Tx, tenantId: string, urls: string[]): Promise<Map<string, ImageUsage>> {
  const list = [...new Set(urls.filter((u) => typeof u === "string" && u.length > 0))].slice(0, MAX_URLS);
  const out = new Map<string, ImageUsage>(list.map((url) => [url, { url, live: 0, draft: 0, historyOnly: false, other: 0, locations: [] }]));
  if (!list.length) return out;
  const likes = list.map(escLike);
  const push = (url: string, loc: UsageLocation) => {
    const u = out.get(url);
    if (!u) return;
    if (loc.kind === "section") {
      if (loc.state === "live") u.live++;
      else if (loc.state === "draft") u.draft++;
    } else u.other++;
    if (u.locations.length < MAX_LOCATIONS) u.locations.push(loc);
  };
  const historySeen = new Map<string, number>();

  const sections = await tx.$queryRaw<{ pageKey: string; sectionKey: string; imageUrl: string | null; body: string | null; bg: string | null; publishedAt: Date | null; supersededAt: Date | null }[]>`
    SELECT "pageKey", "sectionKey", "imageUrl", "body", "style" #>> '{background,imageUrl}' AS bg, "publishedAt", "supersededAt"
    FROM "SectionContent"
    WHERE "tenantId" = ${tenantId} AND ("imageUrl" = ANY(${list}::text[]) OR "style" #>> '{background,imageUrl}' = ANY(${list}::text[]) OR "body" LIKE ANY(${likes}::text[]))`;
  for (const r of sections) {
    const state = stateOf(r.publishedAt, r.supersededAt);
    const hit = new Set<string>();
    if (r.imageUrl && out.has(r.imageUrl)) hit.add(r.imageUrl);
    if (r.bg && out.has(r.bg)) hit.add(r.bg);
    if (r.body) for (const u of list) if (r.body.includes(u)) hit.add(u);
    for (const url of hit) {
      if (state === "history") historySeen.set(url, (historySeen.get(url) ?? 0) + 1);
      push(url, { kind: "section", state, pageKey: r.pageKey, sectionKey: r.sectionKey });
    }
  }
  const og = await tx.$queryRaw<{ pageKey: string; ogImage: string }[]>`SELECT "pageKey", "ogImage" FROM "PageConfig" WHERE "tenantId" = ${tenantId} AND "ogImage" = ANY(${list}::text[])`;
  for (const r of og) push(r.ogImage, { kind: "seo", state: "live", pageKey: r.pageKey, label: "SEO image" });
  const theme = await tx.$queryRaw<{ logoUrl: string | null; faviconUrl: string | null }[]>`SELECT "logoUrl", "faviconUrl" FROM "TenantTheme" WHERE "tenantId" = ${tenantId} AND ("logoUrl" = ANY(${list}::text[]) OR "faviconUrl" = ANY(${list}::text[]))`;
  for (const r of theme) {
    if (r.logoUrl && out.has(r.logoUrl)) push(r.logoUrl, { kind: "theme", state: "live", label: "Logo" });
    if (r.faviconUrl && out.has(r.faviconUrl)) push(r.faviconUrl, { kind: "theme", state: "live", label: "Favicon" });
  }
  const cs = await tx.$queryRaw<{ id: string; beforeImageUrl: string | null; afterImageUrl: string | null; farmerAvatarUrl: string | null }[]>`
    SELECT "id", "beforeImageUrl", "afterImageUrl", "farmerAvatarUrl" FROM "CaseStudy"
    WHERE "tenantId" = ${tenantId} AND ("beforeImageUrl" = ANY(${list}::text[]) OR "afterImageUrl" = ANY(${list}::text[]) OR "farmerAvatarUrl" = ANY(${list}::text[]))`;
  for (const r of cs) for (const u of new Set([r.beforeImageUrl, r.afterImageUrl, r.farmerAvatarUrl])) if (u && out.has(u)) push(u, { kind: "case-study", state: "live", label: "Case study" });
  const prod = await tx.$queryRaw<{ id: string; images: string[] }[]>`SELECT "id", "images" FROM "Product" WHERE "tenantId" = ${tenantId} AND "images" && ${list}::text[]`;
  for (const r of prod) for (const u of new Set(r.images)) if (out.has(u)) push(u, { kind: "product", state: "live", label: "Product" });
  const cat = await tx.$queryRaw<{ image: string }[]>`SELECT "image" FROM "Category" WHERE "tenantId" = ${tenantId} AND "image" = ANY(${list}::text[])`;
  for (const r of cat) push(r.image, { kind: "category", state: "live", label: "Category" });

  for (const [url, n] of historySeen) {
    const u = out.get(url)!;
    u.historyOnly = n > 0 && u.live === 0 && u.draft === 0 && u.other === 0;
  }
  return out;
}

/** True when anything at all (including old versions) references the URL. */
export const isUsedAnywhere = (u: ImageUsage | undefined): boolean => !!u && (u.live > 0 || u.draft > 0 || u.other > 0 || u.historyOnly || u.locations.length > 0);
