import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { actorNameSnapshotOf } from "@/lib/orders/notes";
import { AGENTS_PATH, type AgentRowDTO } from "./shared";

// Module 9.1 — /dashboard/agents and /api/dashboard/agents/* guard.
// ROLE RESOLUTION (documented SRS-gap-fill, see PROJECT-STATE.md): SRS 3.1.1 / Module 6.1 attach no
// role to Field Officers, so it follows the Products/catalog-adjacent set. finance_manager,
// order_manager and content_manager are rejected server-side. Plan gate: Standard minimum (Module
// 3.3's PLAN_GATED_ROUTES "/dashboard/agents" row), passed as guardDashboardRoute's minimumPlan so
// it is a HARD block (page renders the locked preview; API returns 403 plan_upgrade_required).
export const AGENT_ROLES: Role[] = ["tenant_owner", "tenant_admin"]; // 16.3: SRS 3.15 route map = owner, admin only

export interface AgentsRouteActor {
  id: string;
  roles: Role[];
  nameSnapshot: string;
}

export async function guardAgentsRoute(
  req: NextRequest
): Promise<{ ok: true; tenantId: string; actor: AgentsRouteActor } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(
      AGENT_ROLES,
      req.headers.get("x-tenant-id") ?? "",
      "standard",
      undefined,
      req.method,
      AGENTS_PATH
    );
    const user = ctx.session!.user as { id: string; name?: string | null; email?: string | null; roles: Role[] };
    return { ok: true, tenantId: ctx.resolvedTenantId!, actor: { id: user.id, roles: user.roles, nameSnapshot: actorNameSnapshotOf(user) } };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}

export function agentApiError(status: number, error: string, message: string, extra: Record<string, unknown> = {}): NextResponse {
  return NextResponse.json({ error, message, retryable: false, ...extra }, { status });
}

type ListingWithOfficer = {
  id: string;
  officerId: string;
  role: string;
  lat: number;
  lng: number;
  availability: "available" | "busy" | "offline";
  isVerified: boolean;
  isActive: boolean;
  rating: { toString(): string } | number;
  reviewsCount: number;
  createdAt: Date;
  officer: {
    name: string;
    image: string | null;
    phone: string;
    whatsapp: string | null;
    experience: string | null;
    specializations: string[];
    platformVerified: boolean;
    correctionRequestedAt: Date | null;
    correctionNote: string | null;
  };
};

/**
 * The pending flag is derived from the live Officer row on EVERY read (never stored on the
 * listing, never cached), so it clears the moment platform_staff clears correctionRequestedAt.
 */
export function toAgentDTO(l: ListingWithOfficer): AgentRowDTO {
  return {
    id: l.id,
    officerId: l.officerId,
    name: l.officer.name,
    image: l.officer.image,
    phone: l.officer.phone,
    whatsapp: l.officer.whatsapp,
    experience: l.officer.experience,
    specializations: l.officer.specializations,
    platformVerified: l.officer.platformVerified,
    correctionPending: l.officer.correctionRequestedAt !== null,
    correctionNote: l.officer.correctionRequestedAt !== null ? l.officer.correctionNote : null,
    role: l.role,
    lat: l.lat,
    lng: l.lng,
    availability: l.availability,
    isVerified: l.isVerified,
    isActive: l.isActive,
    rating: Number(l.rating),
    reviewsCount: l.reviewsCount,
    createdAt: l.createdAt.toISOString(),
  };
}
