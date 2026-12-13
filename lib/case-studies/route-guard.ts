import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { actorNameSnapshotOf } from "@/lib/orders/notes";
import { isProductLinkLive } from "./product-link";
import {
  CASE_STUDIES_PATH,
  caseStudyTitle,
  type CaseStudyDetailDTO,
  type CaseStudyRowDTO,
  type TimelineEntry,
} from "./shared";

// Module 9.2 — /dashboard/case-studies and /api/dashboard/case-studies/* guard.
// Roles per SRS 3.1.1 / Module 6.1's table: content_manager, tenant_owner, tenant_admin. A
// product_manager / order_manager / finance_manager is rejected SERVER-SIDE even though the nav
// already hides the section from them. No plan gate: Case Studies is available on every plan.
export const CASE_STUDY_ROLES: Role[] = ["content_manager", "tenant_owner", "tenant_admin"];

export interface CaseStudyRouteActor {
  id: string;
  roles: Role[];
  nameSnapshot: string;
}

export async function guardCaseStudiesRoute(
  req: NextRequest
): Promise<{ ok: true; tenantId: string; actor: CaseStudyRouteActor } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(
      CASE_STUDY_ROLES,
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      CASE_STUDIES_PATH
    );
    const user = ctx.session!.user as { id: string; name?: string | null; email?: string | null; roles: Role[] };
    return { ok: true, tenantId: ctx.resolvedTenantId!, actor: { id: user.id, roles: user.roles, nameSnapshot: actorNameSnapshotOf(user) } };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}

export function caseStudyApiError(status: number, error: string, message: string, extra: Record<string, unknown> = {}): NextResponse {
  return NextResponse.json({ error, message, retryable: false, ...extra }, { status });
}

interface CaseStudyWithProduct {
  id: string;
  problem: string;
  solution: string;
  result: string;
  yieldIncrease: string | null;
  crop: string;
  location: string;
  duration: string;
  beforeImageUrl: string | null;
  afterImageUrl: string | null;
  productId: string | null;
  tags: string[];
  farmerName: string;
  farmerAvatarUrl: string | null;
  timeline: unknown;
  successRate: number;
  isPublished: boolean;
  publishedAt: Date | null;
  updatedAt: Date;
  product: { id: string; name: string; images: string[]; archivedAt: Date | null } | null;
}

export const CASE_STUDY_INCLUDE = {
  product: { select: { id: true, name: true, images: true, archivedAt: true } },
} as const;

export function toRowDTO(cs: CaseStudyWithProduct): CaseStudyRowDTO {
  return {
    id: cs.id,
    title: caseStudyTitle(cs),
    crop: cs.crop,
    location: cs.location,
    yieldIncrease: cs.yieldIncrease,
    beforeImageUrl: cs.beforeImageUrl,
    afterImageUrl: cs.afterImageUrl,
    isPublished: cs.isPublished,
    everPublished: cs.publishedAt !== null,
    productId: cs.productId,
    productName: cs.product?.name ?? null,
    // The SAME exported function the Storefront (Module 10.2) will call.
    productLive: isProductLinkLive(cs.product),
    updatedAt: cs.updatedAt.toISOString(),
  };
}

export function toDetailDTO(cs: CaseStudyWithProduct): CaseStudyDetailDTO {
  return {
    id: cs.id,
    updatedAt: cs.updatedAt.toISOString(),
    problem: cs.problem,
    solution: cs.solution,
    result: cs.result,
    yieldIncrease: cs.yieldIncrease ?? "",
    crop: cs.crop,
    location: cs.location,
    duration: cs.duration,
    beforeImageUrl: cs.beforeImageUrl,
    afterImageUrl: cs.afterImageUrl,
    productId: cs.productId,
    product: cs.product
      ? { id: cs.product.id, name: cs.product.name, image: cs.product.images[0] ?? null, archived: !isProductLinkLive(cs.product) }
      : null,
    tags: cs.tags,
    farmerName: cs.farmerName,
    farmerAvatarUrl: cs.farmerAvatarUrl,
    timeline: (Array.isArray(cs.timeline) ? cs.timeline : []) as TimelineEntry[],
    successRate: cs.successRate,
    isPublished: cs.isPublished,
    everPublished: cs.publishedAt !== null,
  };
}
