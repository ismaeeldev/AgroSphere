import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withPlatformContext } from "@/lib/auth-db";
import { seedDefaultCatalog } from "@/prisma/seed/seed-catalog";
import { seedDefaultTenantContent } from "@/lib/tenant-content-seed";
import { sendTenantInviteEmail } from "@/lib/notifications/tenant-applicant";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { invalidateTenantCache } from "@/lib/tenant-cache";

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

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: tenantId } = await params;

  // Acting in a platform capacity on a Tenant that has no tenant-scoped session of its own yet —
  // withPlatformContext, not withTenantContext, matches every other admin-initiated write in
  // this project that touches a tenant before that tenant has any session context to derive
  // app.tenant_id from.
  type ApprovalResult =
    | { approved: true; ownerEmail: string; ownerName: string; subdomain: string }
    | { approved: false };
  let approvalResult: ApprovalResult;

  try {
    approvalResult = await withPlatformContext<ApprovalResult>(async (tx) => {
      // Atomic conditional update closes the concurrent-approval race: two admins (or a
      // double-click, or a network retry) hitting this route for the same tenant near-
      // simultaneously must not both read status==="pending" before either write commits.
      // updateMany + checking count===1 is the only way to express a WHERE-guarded conditional
      // update in Prisma — update() alone only supports a unique-key WHERE.
      const updated = await tx.tenant.updateMany({
        where: { id: tenantId, status: "pending" },
        data: { status: "active", priceLockedAt: new Date() },
      });
      if (updated.count !== 1) {
        return { approved: false };
      }

      const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } });

      if (!tenant.ownerEmail || !tenant.ownerName) {
        // Should be unreachable for any tenant that went through the real signup wizard
        // (Module 4.5 now persists these on Tenant at submission time) — but a manually-created
        // tenant could theoretically lack them. Fail loudly (rolling back the status change)
        // rather than create an ownerless tenant_owner account or send an invite to nobody.
        throw new Error(`Tenant ${tenantId} has no ownerEmail/ownerName — cannot create owner account.`);
      }

      // regulatoryReviewStatus is already set correctly at signup time (Module 4.5's submit
      // route derives it from the applicant's regulatory declaration) — left untouched here on
      // purpose. This field's source of truth is the applicant's own declaration.

      // Real bug found during 5.2's verification: the platform-context flag alone does NOT let
      // this transaction insert a tenant-scoped User — User's RLS policy only admits
      // (tenantId = app.tenant_id) OR (tenantId IS NULL AND platform context). The owner row has
      // a real tenantId, so every approval failed with "new row violates row-level security
      // policy for table User" until app.tenant_id was also set for THIS transaction (set_config
      // with is_local=true — transaction-scoped, same pattern seedDefaultCatalog already uses).
      // The platform flag stays set, so the tenantId:null AuditLog row below still passes.
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;

      await tx.user.create({
        data: {
          tenantId,
          name: tenant.ownerName,
          email: tenant.ownerEmail,
          roles: ["tenant_owner"],
          // passwordHash left null — the invite email's password-SET link (Module 3.4's reset-
          // token system) is what lets the owner set one.
        },
      });

      // Catalog + theme/CMS content seeding, per SRS 2.2.1 step 5 — same transaction (tx passed
      // through explicitly), so a seeding failure rolls back the owner-creation and status-change
      // above too.
      await seedDefaultCatalog(tenantId, undefined, tx);
      await seedDefaultTenantContent(tx, tenantId);

      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          actorNameSnapshot: actor?.name ?? actor?.email ?? "platform-admin",
          tenantId: null,
          action: AUDIT_ACTIONS.TENANT_APPROVED,
          targetType: "Tenant",
          targetId: tenantId,
          metadata: { ownerEmail: tenant.ownerEmail },
        },
      });

      return { approved: true, ownerEmail: tenant.ownerEmail, ownerName: tenant.ownerName, subdomain: tenant.subdomain };
    });
  } catch (err) {
    // Any write above throwing rolls back the ENTIRE transaction — status/priceLockedAt, the
    // owner User, the seeded catalog/content and the AuditLog row all revert together.
    console.error(`Tenant approval transaction failed for ${tenantId}:`, err);
    return NextResponse.json(
      { error: "approval_failed", message: "Approval could not be completed. Please try again.", retryable: true },
      { status: 500 }
    );
  }

  if (!approvalResult.approved) {
    return NextResponse.json(
      { error: "tenant_not_pending", message: "This tenant is not awaiting review.", retryable: false },
      { status: 409 }
    );
  }

  // Everything below runs AFTER the transaction has committed — external network calls never
  // hold a DB transaction open, and their failure is never reported as "approval failed".

  // Module 7.2 (Pass II item 8): Module 3.2's tenant cache stores a resolved tenant for 45s — so a
  // visit to this subdomain while it was still `pending` (e.g. the applicant checking their URL)
  // left a cached `status: "pending"` entry that would keep the brand-new storefront showing the
  // "store unavailable" block page for up to 45s after approval. Evict it now so the very next
  // request re-reads `active`. Best-effort: a Redis failure only means waiting out the TTL.
  try {
    await invalidateTenantCache(approvalResult.subdomain);
  } catch (err) {
    console.error(`Tenant cache invalidation failed after approving ${tenantId}:`, err);
  }

  try {
    await sendTenantInviteEmail({ tenantId, ...approvalResult });
  } catch (err) {
    // TODO(Module 14.2): route through Sentry once the SDK is initialized; console.error is the
    // project's current logging convention for post-commit side-effect failures.
    console.error(`Invite email failed to send for tenant ${tenantId}:`, err);
    await withPlatformContext((tx) =>
      tx.tenant.update({ where: { id: tenantId }, data: { inviteEmailFailedAt: new Date() } })
    );
    return NextResponse.json({ success: true, warnings: ["invite_email_failed"] });
  }

  return NextResponse.json({ success: true });
}

export const POST = withCsrfCheck(null, handler);
