import { cache } from "react";
import { withTenantContext } from "@/lib/auth-db";
import { safeImageUrl } from "@/lib/storefront/home-content";
import { isProductLinkLive } from "@/lib/case-studies/product-link";
import type { TimelineEntry } from "@/lib/case-studies/shared";

// Module 10.2 (SRS 4.5) - the PUBLIC read side of Module 9.2's CaseStudy. Every read here:
//  - runs inside withTenantContext (RLS) AND filters `tenantId` explicitly (tenant-isolated twice);
//  - is restricted to `isPublished = true`: a draft, or a case study that was published and later
//    unpublished, is unreachable from the grid, the filter chips, the detail URL and Similar Cases;
//  - is NOT cached, so unpublishing takes effect on the very next request (no stale window).

export const CASE_GRID_LIMIT = 48;
export const SIMILAR_CASE_LIMIT = 4;
const MAX_TAG_LENGTH = 30;
const MAX_ID_LENGTH = 64;


export type CaseCard = {
  id: string;
  title: string;
  problem: string;
  crop: string;
  location: string;
  yieldIncrease: string | null;
  beforeImage: string | null;
  afterImage: string | null;
  farmerName: string;
  tags: string[];
};

export type CaseDetail = CaseCard & {
  solution: string;
  result: string;
  duration: string;
  successRate: number;
  farmerAvatar: string | null;
  timeline: TimelineEntry[];
  product: { id: string; name: string; image: string | null; live: boolean } | null;
};

const cardSelect = {
  id: true,
  problem: true,
  crop: true,
  location: true,
  yieldIncrease: true,
  beforeImageUrl: true,
  afterImageUrl: true,
  farmerName: true,
  tags: true,
} as const;

type CardRow = {
  id: string;
  problem: string;
  crop: string;
  location: string;
  yieldIncrease: string | null;
  beforeImageUrl: string | null;
  afterImageUrl: string | null;
  farmerName: string;
  tags: string[];
};

function toCard(r: CardRow): CaseCard {
  return {
    id: r.id,
    title: `${r.crop} — ${r.location}`,
    problem: r.problem,
    crop: r.crop,
    location: r.location,
    yieldIncrease: r.yieldIncrease,
    beforeImage: safeImageUrl(r.beforeImageUrl),
    afterImage: safeImageUrl(r.afterImageUrl),
    farmerName: r.farmerName,
    tags: r.tags,
  };
}

/** `?tag=` -> a normalized tag (same normalization as the Dashboard's normalizeTags) or null. */
export function parseTagParam(raw: string | string[] | undefined): string | null {
  const v = (Array.isArray(raw) ? raw[0] : raw) ?? "";
  const t = v.trim().toLowerCase().replace(/\s+/g, " ").slice(0, MAX_TAG_LENGTH);
  return t || null;
}

/** Published case studies for the grid, newest-published first, optionally narrowed to one tag. */
export async function getPublishedCases(tenantId: string, tag: string | null): Promise<CaseCard[]> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.caseStudy.findMany({
      where: { tenantId, isPublished: true, ...(tag ? { tags: { has: tag } } : {}) },
      select: cardSelect,
      orderBy: [{ publishedAt: "desc" }, { id: "asc" }],
      take: CASE_GRID_LIMIT,
    })
  );
  return rows.map(toCard);
}

/** Filter chips: the union of tags across PUBLISHED rows only, in ONE raw query (no JS reduce). */
export async function getPublishedTags(tenantId: string): Promise<string[]> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.$queryRaw<{ tag: string }[]>`SELECT DISTINCT unnest(tags) AS tag FROM "CaseStudy" WHERE "tenantId" = ${tenantId} AND "isPublished" = true ORDER BY tag`
  );
  return rows.map((r) => r.tag);
}

/** NaN/null-safe 0-100 integer. */
export function clampPercent(n: unknown): number {
  const v = typeof n === "number" && Number.isFinite(n) ? n : 0;
  return Math.round(Math.min(100, Math.max(0, v)));
}

function parseTimeline(v: unknown): TimelineEntry[] {
  if (!Array.isArray(v)) return [];
  const out: TimelineEntry[] = [];
  for (const e of v) {
    if (!e || typeof e !== "object") continue;
    const { day, title, description } = e as Record<string, unknown>;
    if (typeof day !== "number" || typeof title !== "string") continue;
    out.push({ day, title, description: typeof description === "string" ? description : "" });
  }
  return out;
}

/**
 * One published case study of THIS tenant. A nonexistent id, a draft, an unpublished one and another
 * tenant's id all return null (-> the identical notFound()), so nothing distinguishes them.
 */
export const getPublishedCase = cache(async (tenantId: string, rawId: string): Promise<CaseDetail | null> => {
  if (!rawId || rawId.length > MAX_ID_LENGTH) return null;
  const r = await withTenantContext(tenantId, (tx) =>
    tx.caseStudy.findFirst({
      where: { id: rawId, tenantId, isPublished: true },
      select: {
        ...cardSelect,
        solution: true,
        result: true,
        duration: true,
        successRate: true,
        farmerAvatarUrl: true,
        timeline: true,
        product: { select: { id: true, name: true, images: true, archivedAt: true } },
      },
    })
  );
  if (!r) return null;
  return {
    ...toCard(r),
    solution: r.solution,
    result: r.result,
    duration: r.duration,
    successRate: clampPercent(r.successRate),
    farmerAvatar: safeImageUrl(r.farmerAvatarUrl),
    timeline: parseTimeline(r.timeline).sort((a, b) => a.day - b.day),
    product: r.product
      ? { id: r.product.id, name: r.product.name, image: safeImageUrl(r.product.images[0]), live: isProductLinkLive(r.product) }
      : null,
  };
});

/**
 * Similar Cases: ONE findMany, same tenant, published only, never the current case. The tag clause is
 * included only when the current case HAS tags (an empty `hasSome: []` is a vacuous edge case), so a
 * tagless case matches on crop alone.
 */
export async function getSimilarCases(tenantId: string, current: { id: string; tags: string[]; crop: string }): Promise<CaseCard[]> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.caseStudy.findMany({
      where: {
        tenantId,
        isPublished: true,
        id: { not: current.id },
        OR: [...(current.tags.length > 0 ? [{ tags: { hasSome: current.tags } }] : []), { crop: current.crop }],
      },
      select: cardSelect,
      orderBy: [{ publishedAt: "desc" }, { id: "asc" }],
      take: SIMILAR_CASE_LIMIT,
    })
  );
  return rows.map(toCard);
}
