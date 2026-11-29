import { NextRequest, NextResponse } from "next/server";
import { platformAnalyticsDb } from "@/lib/platform-analytics-db";
import { DELETE_REASON_MAX, DELETE_REASON_MIN, OPEN_PAID_ORDER_STATUSES, deleteBlockedByOpenOrders, openOrdersMessage } from "@/lib/tenant-delete-guard";
import { z } from "zod";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { enforceStepUp } from "@/lib/guards/step-up";
import { withPlatformContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import { inngest } from "@/lib/inngest/client";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { demoTenantGuard } from "@/lib/demo/protect";
import { invalidateTenantCache } from "@/lib/tenant-cache";
import { withErrorHandling } from "@/lib/with-error-handling";

const deleteSchema = z.object({
  // Exact, case-sensitive match against the tenant's real subdomain — no trim/lowercase leniency.
  // A typed-confirmation safeguard that accepts near-matches defeats its own purpose.
  confirmSubdomain: z.string(),
  // F-603: every deletion carries a reason (audited), and open paid orders must be acknowledged.
  reason: z.string().trim().min(DELETE_REASON_MIN).max(DELETE_REASON_MAX),
  acknowledgeOpenOrders: z.boolean().optional(),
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
  const stepUp = enforceStepUp(req, actor?.id); // RX5: sensitive action needs a fresh MFA step-up
  if (stepUp) return stepUp;

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: tenantId } = await params;

  const demoBlock = await demoTenantGuard(tenantId);
  if (demoBlock) return demoBlock;

  const body = await req.json().catch(() => null);
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_input", message: "A confirmation subdomain and a reason (at least 5 characters) are required.", retryable: false },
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

  // F-603: paid, undelivered orders and open disputes block the delete until the platform owner acknowledges them.
  const openOrders = await platformAnalyticsDb.order.count({ where: { tenantId, status: { in: [...OPEN_PAID_ORDER_STATUSES] } } });
  if (deleteBlockedByOpenOrders(openOrders, parsed.data.acknowledgeOpenOrders)) {
    return NextResponse.json({ error: "open_paid_orders", message: openOrdersMessage(openOrders), openOrders, retryable: false }, { status: 409 });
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
          metadata: { subdomain: tenant.subdomain, reason: parsed.data.reason, openPaidOrders: openOrders, acknowledgedOpenOrders: parsed.data.acknowledgeOpenOrders === true },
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

  try {
    await invalidateTenantCache(tenant.subdomain);
  } catch (err) {
    console.error(`Tenant cache invalidation failed after delete for ${tenantId}:`, err);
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
  // B-07: stop billing for the deletion window (idempotent; the nightly sweep re-applies it if this call fails).
  try {
    const { setTenantBillingPaused } = await import("@/lib/billing/deletion-billing");
    await setTenantBillingPaused(tenantId, true);
  } catch (err) {
    console.error(`Billing pause failed after delete for ${tenantId} (nightly sweep will retry):`, err);
  }

  try {
    await inngest.send({ name: "tenant/deleted.v1", data: { tenantId } });
  } catch (err) {
    console.error(`Failed to enqueue tenant-deletion export job for ${tenantId}:`, err);
    // Not lost: the outbox retry job re-sends it (NotificationOutbox row survives via tenant FK until hard delete).
    const { writeOutbox } = await import("@/lib/notifications/outbox");
    await writeOutbox({
      tenantId,
      kind: "tenant_deleted",
      dedupeKey: `tenant-deleted:${tenantId}`,
      payload: { tenantId },
      lastError: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ success: true, warnings: ["export_job_enqueue_failed"] });
  }

  return NextResponse.json({ success: true });
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
