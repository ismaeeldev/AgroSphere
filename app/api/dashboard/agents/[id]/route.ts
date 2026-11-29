import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { agentApiError, guardAgentsRoute, toAgentDTO } from "@/lib/agents/route-guard";
import { EDITABLE_LISTING_KEYS, parseListingInput } from "@/lib/agents/shared";
import { withErrorHandling } from "@/lib/with-error-handling";

// PATCH /api/dashboard/agents/[id] — `id` is the OfficerTenantListing id (NOT Officer.id; the
// guide's [listingId]/[officerId] pair collides in Next's router, so both live under [id] and
// resolve the Officer from this tenant's own listing). Three shapes, strict key whitelist:
//   { isVerified: boolean }   verify / un-verify   (the confirm dialog for un-verify is UI-side)
//   { isActive: boolean }     deactivate / reactivate
//   { role, lat, lng, availability }   edit tenant-specific fields
// Anything else (e.g. name, phone, specializations, officerId, rating) is rejected 400: this route
// only ever writes OfficerTenantListing, scoped (id, tenantId), and never the shared Officer row.
async function patchHandler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardAgentsRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return agentApiError(400, "validation_error", "Invalid request.");
  const keys = Object.keys(body);

  type Change = { data: Record<string, unknown>; action: string };
  let change: Change;

  if (keys.length === 1 && keys[0] === "isVerified" && typeof body.isVerified === "boolean") {
    change = {
      data: { isVerified: body.isVerified },
      action: body.isVerified ? AUDIT_ACTIONS.OFFICER_VERIFIED : AUDIT_ACTIONS.OFFICER_UNVERIFIED,
    };
  } else if (keys.length === 1 && keys[0] === "isActive" && typeof body.isActive === "boolean") {
    change = {
      data: { isActive: body.isActive },
      action: body.isActive ? AUDIT_ACTIONS.OFFICER_LISTING_REACTIVATED : AUDIT_ACTIONS.OFFICER_LISTING_DEACTIVATED,
    };
  } else {
    const unknown = keys.filter((k) => !(EDITABLE_LISTING_KEYS as readonly string[]).includes(k));
    if (unknown.length > 0) {
      return agentApiError(400, "validation_error", `Only your listing details can be changed here (not ${unknown.join(", ")}).`, {
        field: unknown[0],
      });
    }
    // A listing edit sends all four fields; parseListingInput defaults a MISSING availability to "available",
    // which on PATCH would silently reset a Busy/Offline officer.
    if (!("availability" in body)) return agentApiError(400, "validation_error", "Choose Available, Busy or Offline.", { field: "availability" });
    const parsed = parseListingInput(body);
    if (!parsed.ok) return agentApiError(400, "validation_error", parsed.message, { field: parsed.field });
    change = { data: { ...parsed.data }, action: AUDIT_ACTIONS.OFFICER_LISTING_UPDATED };
  }

  const updated = await withTenantContext(tenantId, async (tx) => {
    const res = await tx.officerTenantListing.updateMany({ where: { id, tenantId }, data: change.data });
    if (res.count !== 1) return null;
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.nameSnapshot,
        tenantId,
        action: change.action,
        targetType: "OfficerTenantListing",
        targetId: id,
        metadata: { changed: Object.keys(change.data) },
      },
    });
    return tx.officerTenantListing.findUnique({ where: { id }, include: { officer: true } });
  });
  if (!updated) return agentApiError(404, "not_found", "Listing not found.");
  return NextResponse.json({ agent: toAgentDTO(updated) });
}

export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, patchHandler));
