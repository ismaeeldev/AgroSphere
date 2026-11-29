import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { agentApiError, guardAgentsRoute, toAgentDTO } from "@/lib/agents/route-guard";
import { isTenantImageUrl } from "@/lib/case-studies/shared";
import { CONSENT_REQUIRED_MESSAGE, parseListingInput, parseNewOfficer, type NewOfficerInput } from "@/lib/agents/shared";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET — this tenant's listings joined with the read-only Officer identity. Queried FROM
// OfficerTenantListing (tenantId-filtered + RLS), never from Officer directly. rating/reviewsCount
// are the LISTING's own per-tenant values.
async function GETImpl(req: NextRequest) {
  const guard = await guardAgentsRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const listings = await withTenantContext(tenantId, (tx) =>
    tx.officerTenantListing.findMany({ where: { tenantId }, include: { officer: true }, orderBy: { createdAt: "desc" }, take: 500 })
  );
  return NextResponse.json({ agents: listings.map(toAgentDTO) });
}

// POST — create an OfficerTenantListing for THIS tenant, either for an existing Officer
// ({ officerId }) or for a brand-new identity ({ newOfficer }) created in the SAME transaction (so
// abandoning the dialog before the last step can never leave an orphan Officer row).
//
// CONSENT IS ENFORCED HERE, not just in the UI: `consent` must be literally `true`, otherwise 400
// and nothing is written. consentRecordedAt is stamped server-side (never client-supplied).
//
// The Officer INSERT goes through the create_officer() SECURITY DEFINER function because the
// tenant-scoped role has no write privilege on Officer at all (see schema.prisma). This route can
// never modify an EXISTING Officer.
async function postHandler(req: NextRequest) {
  const guard = await guardAgentsRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return agentApiError(400, "validation_error", "Invalid request.");

  if (body.consent !== true) return agentApiError(400, "consent_required", CONSENT_REQUIRED_MESSAGE, { field: "consent" });

  const listing = parseListingInput(body);
  if (!listing.ok) return agentApiError(400, "validation_error", listing.message, { field: listing.field });

  const existingOfficerId = typeof body.officerId === "string" && body.officerId ? body.officerId : null;
  let newOfficer: NewOfficerInput | null = null;
  if (existingOfficerId && body.newOfficer) return agentApiError(400, "validation_error", "Choose an existing officer or create a new one, not both.");
  if (!existingOfficerId) {
    const parsed = parseNewOfficer(body.newOfficer);
    if (!parsed.ok) return agentApiError(400, "validation_error", parsed.message, { field: parsed.field });
    newOfficer = parsed.data;
    // The shared identity may only carry a photo THIS tenant uploaded through our own route
    // (agrosphere/{tenantId}/officers/...), not another tenant's asset or a foreign Cloudinary account.
    if (newOfficer.image) {
      // Same validator as the CMS / case-study parsers (https + res.cloudinary.com + own cloud name + this tenant's folder), plus the officers subfolder.
      let okImg = false;
      try {
        okImg = isTenantImageUrl(newOfficer.image, tenantId) && new URL(newOfficer.image).pathname.includes(`/agrosphere/${tenantId}/officers/`);
      } catch {}
      if (!okImg) return agentApiError(400, "validation_error", "Upload the photo again — that image isn't valid.", { field: "image" });
    }
  }

  try {
    const result = await withTenantContext(tenantId, async (tx) => {
      let officerId = existingOfficerId;
      if (officerId) {
        const found = await tx.officer.findUnique({ where: { id: officerId }, select: { id: true } });
        if (!found) return { kind: "officer_not_found" as const };
        const dup = await tx.officerTenantListing.findUnique({ where: { tenantId_officerId: { tenantId, officerId } }, select: { id: true } });
        if (dup) return { kind: "already_listed" as const };
      } else if (newOfficer) {
        const rows = await tx.$queryRaw<{ create_officer: string }[]>`
          SELECT create_officer(${randomUUID()}, ${newOfficer.name}, ${newOfficer.image}, ${newOfficer.phone},
                                ${newOfficer.whatsapp}, ${newOfficer.experience}, ${newOfficer.specializations}::text[])
        `;
        officerId = rows[0].create_officer;
      }
      const created = await tx.officerTenantListing.create({
        data: {
          tenantId,
          officerId: officerId!,
          role: listing.data.role,
          lat: listing.data.lat,
          lng: listing.data.lng,
          availability: listing.data.availability,
          consentRecordedAt: new Date(),
        },
        include: { officer: true },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          actorNameSnapshot: actor.nameSnapshot,
          tenantId,
          action: AUDIT_ACTIONS.OFFICER_LISTED,
          targetType: "OfficerTenantListing",
          targetId: created.id,
          metadata: { officerId: created.officerId, newIdentity: !existingOfficerId },
        },
      });
      return { kind: "created" as const, created };
    });

    if (result.kind === "officer_not_found") return agentApiError(404, "not_found", "That officer no longer exists — search again.");
    if (result.kind === "already_listed") {
      return agentApiError(409, "already_listed", "You've already listed this officer. Reactivate their existing listing instead.");
    }
    return NextResponse.json({ agent: toAgentDTO(result.created) }, { status: 201 });
  } catch (err) {
    // Concurrent double-submit racing past the pre-check hits @@unique([tenantId, officerId]).
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return agentApiError(409, "already_listed", "You've already listed this officer. Reactivate their existing listing instead.");
    }
    throw err;
  }
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, postHandler));

export const GET = withErrorHandling(GETImpl);
