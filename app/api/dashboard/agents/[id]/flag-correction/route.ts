import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { agentApiError, guardAgentsRoute } from "@/lib/agents/route-guard";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST { note } — flag the shared Officer identity for platform_staff review (SRS 3.6.2a).
// `id` is THIS tenant's OfficerTenantListing id; the Officer is resolved from it, so a tenant can
// only flag an officer it actually lists (an arbitrary Officer id in the URL is not accepted).
//
// The write goes through flag_officer_correction() (SECURITY DEFINER): the tenant-scoped role has
// no UPDATE privilege on Officer. The function sets ONLY correctionRequestedAt/correctionNote and
// only while no flag is pending, so repeat flagging is a 409 and the first note is never overwritten.
async function postHandler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardAgentsRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;

  const body = (await req.json().catch(() => null)) as { note?: unknown } | null;
  const note = typeof body?.note === "string" ? body.note.trim() : "";
  if (note.length < 3) return agentApiError(400, "validation_error", "Describe what needs to be corrected (at least a few words).", { field: "note" });
  if (note.length > 500) return agentApiError(400, "validation_error", "Keep the note to 500 characters or fewer.", { field: "note" });

  const result = await withTenantContext(tenantId, async (tx) => {
    const listing = await tx.officerTenantListing.findFirst({ where: { id, tenantId }, select: { officerId: true } });
    if (!listing) return "not_found" as const;
    const rows = await tx.$queryRaw<{ flag_officer_correction: boolean }[]>`
      SELECT flag_officer_correction(${listing.officerId}, ${note})
    `;
    if (!rows[0]?.flag_officer_correction) return "already_pending" as const;
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.nameSnapshot,
        tenantId,
        action: AUDIT_ACTIONS.OFFICER_CORRECTION_FLAGGED,
        targetType: "Officer",
        targetId: listing.officerId,
        metadata: { listingId: id, note },
      },
    });
    return "flagged" as const;
  });

  if (result === "not_found") return agentApiError(404, "not_found", "Listing not found.");
  if (result === "already_pending") {
    return agentApiError(409, "correction_already_pending", "A correction is already pending review for this officer.");
  }
  return NextResponse.json({ success: true }, { status: 201 });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, postHandler));
