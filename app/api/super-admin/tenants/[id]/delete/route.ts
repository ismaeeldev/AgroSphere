import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCsrfCheck } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withPlatformContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import { inngest } from "@/lib/inngest/client";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

const deleteSchema = z.object({
  // Exact, case-sensitive match against the tenant's real subdomain — no trim/lowercase leniency.
  // A typed-confirmation safeguard that accepts near-matches defeats its own purpose.
  confirmSubdomain: z.string(),
});

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

async function handler(req: NextRequest, ...args: unknown[]) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardSuperAdminRoute(["platform_owner"]);
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const actor = guardCtx.session?.user;

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: tenantId } = await params;

  const body = await req.json().catch(() => null);
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_input", message: "A confirmation subdomain is required.", retryable: false },
      { status: 400 }
    );
  }

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { subdomain: true } });
  if (!tenant) {
    return NextResponse.json({ error: "not_found", message: "Tenant not found.", retryable: false }, { status: 404 });
  }
  // Exact, case-sensitive string equality — === does no trimming or case-folding on its own.
  if (parsed.data.confirmSubdomain !== tenant.subdomain) {
    return NextResponse.json(
      { error: "confirmation_mismatch", message: "The typed subdomain does not match exactly.", retryable: false },
      { status: 400 }
    );
  }

  // Phase 1: a single transaction. The subdomain-retirement flag is set in the SAME transaction
  // as the deletion marker — a tenant that's "deleted" but whose subdomain isn't yet retired is
  // an inconsistent intermediate state this project never allows to exist, even momentarily.
  let deleted: boolean;
  try {
    deleted = await withPlatformContext(async (tx) => {
      const now = new Date();
      // Same atomic race-closing pattern as suspend/reactivate — re-deleting an already-deleted
      // tenant is a 409-class no-op, never a silent re-run of the sequence.
      const updated = await tx.tenant.updateMany({
        where: { id: tenantId, deletedAt: null },
        data: {
          deletedAt: now,
          deletionRecoveryExpiresAt: new Date(now.getTime() + THIRTY_DAYS_MS),
          subdomainRetired: true,
        },
      });
      if (updated.count !== 1) return false;

      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          actorNameSnapshot: actor?.name ?? actor?.email ?? "platform-admin",
          tenantId: null,
          action: AUDIT_ACTIONS.TENANT_DELETED,
          targetType: "Tenant",
          targetId: tenantId,
          metadata: { subdomain: tenant.subdomain },
        },
      });
      return true;
    });
  } catch (err) {
    console.error(`Tenant delete transaction failed for ${tenantId}:`, err);
    return NextResponse.json(
      { error: "delete_failed", message: "Deletion could not be completed. Please try again.", retryable: true },
      { status: 500 }
    );
  }

  if (!deleted) {
    return NextResponse.json(
      { error: "already_deleted", message: "This tenant has already been deleted.", retryable: false },
      { status: 409 }
    );
  }

  // Phase 2: only after Phase 1 commits. Enqueues the per-customer data-export email job — NOT
  // the staff hard-delete / AI-document purge, which is a SEPARATE, later-scheduled job (the
  // 30-day expiry job) run at the END of the recovery window, never immediately here. Immediate
  // execution would contradict the "30-day recovery window" framing — recovery implies the data
  // must still exist for those 30 days.
  //
  // Real bug found during live testing: an unhandled inngest.send() rejection (e.g. no reachable
  // Inngest Dev Server / event endpoint) crashed this ENTIRE route after Phase 1 had already
  // committed — the exact "a post-commit side-effect failure must never be reported as the
  // primary action failing" mistake this project's approve/reject routes already avoid for email
  // sends. Phase 1's DB state is the source of truth for whether delete "succeeded"; a failure to
  // enqueue the export job is logged and surfaced as a warning, never a 500.
  try {
    await inngest.send({ name: "tenant/deleted", data: { tenantId } });
  } catch (err) {
    console.error(`Failed to enqueue tenant-deletion export job for ${tenantId}:`, err);
    return NextResponse.json({ success: true, warnings: ["export_job_enqueue_failed"] });
  }

  return NextResponse.json({ success: true });
}

export const POST = withCsrfCheck(null, handler);
