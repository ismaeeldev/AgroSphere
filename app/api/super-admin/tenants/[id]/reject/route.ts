import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { enforceStepUp } from "@/lib/guards/step-up";
import { withPlatformContext } from "@/lib/auth-db";
import { sendTenantRejectionEmail } from "@/lib/notifications/tenant-applicant";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";
import { reportError } from "@/lib/error-reporting";
import { invalidateTenantCache } from "@/lib/tenant-cache";

const REASON_MIN = 10;
const REASON_MAX = 1000;

// SRS 2.2.1c rejection flow. Same guard/CSRF composition and the SAME atomic conditional-update
// race guard as the approve route — see that file for the full rationale.
async function handler(req: NextRequest, ...args: unknown[]) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardSuperAdminRoute(["platform_owner", "platform_staff"]);
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const actor = guardCtx.session?.user;
  // SA-A-07: reject is the sibling of approve (which needs step-up): a tenant-visible decision that e-mails the applicant.
  const stepUp = enforceStepUp(req, actor?.id);
  if (stepUp) return stepUp;

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: tenantId } = await params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const rawReason = (body as { reason?: unknown } | null)?.reason;
  const reason = typeof rawReason === "string" ? rawReason.trim() : "";
  if (reason.length < REASON_MIN || reason.length > REASON_MAX) {
    return NextResponse.json(
      { error: "invalid_reason", message: "Reason must be between 10 and 1000 characters.", retryable: false },
      { status: 400 }
    );
  }

  type RejectionResult =
    | { rejected: true; ownerEmail: string | null; ownerName: string | null; companyName: string }
    | { rejected: false };
  let result: RejectionResult;
  let originalSubdomain: string | null = null;

  try {
    result = await withPlatformContext<RejectionResult>(async (tx) => {
      // FIRST statement: atomic pending -> rejected transition. Two concurrent reject (or
      // approve + reject) requests can never both pass this WHERE guard.
      const updated = await tx.tenant.updateMany({
        where: { id: tenantId, status: "pending", deletedAt: null }, // audit B-007: a soft-deleted application is not reviewable
        // Stored as the raw (trimmed) plain-text string — never pre-escaped/HTML. Every renderer
        // must treat it as text (React's JSX text interpolation on the status page does; the
        // rejection email passes it through escapeHtml).
        data: { status: "rejected", rejectionReason: reason },
      });
      if (updated.count !== 1) {
        return { rejected: false };
      }

      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { name: true, ownerEmail: true, ownerName: true, subdomain: true },
      });
      // A-003 / SD-113 (SRS 2.2.1c): a rejected applicant may reapply with corrected details, so the name this never-issued application held is released.
      // The unique constraint is on Tenant.subdomain, so the rejected row is renamed; the original is kept in the audit row below.
      const releasedSubdomain = `rejected-${tenantId.toLowerCase()}`.slice(0, 63);
      await tx.tenant.update({ where: { id: tenantId }, data: { subdomain: releasedSubdomain } });
      originalSubdomain = tenant.subdomain;

      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          actorNameSnapshot: actor?.name ?? actor?.email ?? "platform-admin",
          tenantId: null,
          action: AUDIT_ACTIONS.TENANT_REJECTED,
          targetType: "Tenant",
          targetId: tenantId,
          metadata: { reason, originalSubdomain: tenant.subdomain },
        },
      });

      return { rejected: true, ownerEmail: tenant.ownerEmail, ownerName: tenant.ownerName, companyName: tenant.name };
    });
  } catch (err) {
    console.error(`Tenant rejection transaction failed for ${tenantId}:`, err);
    return NextResponse.json(
      { error: "rejection_failed", message: "Rejection could not be completed. Please try again.", retryable: true },
      { status: 500 }
    );
  }

  if (!result.rejected) {
    return NextResponse.json(
      { error: "tenant_not_pending", message: "This tenant is not awaiting review.", retryable: false },
      { status: 409 }
    );
  }

  if (originalSubdomain) await invalidateTenantCache(originalSubdomain).catch((e) => console.error("[reject] cache invalidation failed:", e instanceof Error ? e.name : "error"));

  // Post-commit, non-transactional. A rejection email failure is lower-stakes than an invite
  // failure (the applicant can still see the reason on their status page) — logged, never
  // reported as the rejection itself failing.
  if (result.ownerEmail) {
    try {
      await sendTenantRejectionEmail({
        tenantId,
        ownerEmail: result.ownerEmail,
        ownerName: result.ownerName ?? "there",
        companyName: result.companyName,
        reason,
      });
    } catch (err) {
      reportError(err, { route: "super-admin/tenants/reject", tenantId, source: "server" });
      console.error(`Rejection email failed to send for tenant ${tenantId}:`, err);
      return NextResponse.json({ success: true, warnings: ["rejection_email_failed"] });
    }
  } else {
    console.error(`Tenant ${tenantId} rejected but has no ownerEmail — no rejection email sent.`);
    return NextResponse.json({ success: true, warnings: ["rejection_email_failed"] });
  }

  return NextResponse.json({ success: true });
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
