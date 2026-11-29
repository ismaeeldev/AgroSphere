import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { enforceStepUp } from "@/lib/guards/step-up";
import { withPlatformContext } from "@/lib/auth-db";
import { seedDefaultCatalog } from "@/prisma/seed/seed-catalog";
import { seedDefaultTenantContent } from "@/lib/tenant-content-seed";
import { sendTenantInviteEmail } from "@/lib/notifications/tenant-applicant";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { invalidateTenantCache } from "@/lib/tenant-cache";
import { withErrorHandling } from "@/lib/with-error-handling";
import { reportError } from "@/lib/error-reporting";
import { prisma } from "@/lib/prisma";
import { getStripe } from "@/lib/stripe/client";
import { trialEndFrom } from "@/lib/billing/trial";
import { ensureStripeCustomer } from "@/lib/billing/stripe-subscription";

class OwnerDetailsMissingError extends Error {
  constructor(tenantId: string) {
    super(`Tenant ${tenantId} has no ownerEmail/ownerName — cannot create owner account.`);
    this.name = "OwnerDetailsMissingError";
  }
}

const REGISTRY_EVIDENCE_MAX = 500;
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
  const stepUp = enforceStepUp(req, actor?.id); // approval provisions a store, an owner account and sends an invite: fresh MFA step-up
  if (stepUp) return stepUp;
  // SA-021 / SRS 2.2.1 step 2 (server half): the three manual review checks (trademark/legitimacy, registry verification, regulatory
  // declaration) are REQUIRED by the server, not a UI courtesy. Anything but all three === true is refused before any data is touched.
  // The attestation (who, when, which checks) is recorded in the audit row below.
  const reqBody = (await req.json().catch(() => null)) as { checklist?: Record<string, unknown>; registryEvidence?: unknown; emailConfirmedOffline?: unknown } | null;
  const raw = reqBody?.checklist && typeof reqBody.checklist === "object" ? reqBody.checklist : null;
  const checklist = { trademark: raw?.trademark === true, registry: raw?.registry === true, regulatory: raw?.regulatory === true };
  if (!checklist.trademark || !checklist.registry || !checklist.regulatory) {
    return NextResponse.json(
      {
        error: "checklist_incomplete",
        message: "Complete the review checklist (trademark check, registry verification, regulatory declaration) before approving.",
        retryable: false,
        missing: (Object.keys(checklist) as (keyof typeof checklist)[]).filter((k) => !checklist[k]),
      },
      { status: 400 }
    );
  }

  // SA-045: free-text evidence of the registry check (e.g. registry URL / extract reference), length-capped, stored in the audit row with who/when.
  let registryEvidence: string | null = null;
  if (reqBody?.registryEvidence !== undefined && reqBody.registryEvidence !== null) {
    if (typeof reqBody.registryEvidence !== "string" || reqBody.registryEvidence.trim().length > REGISTRY_EVIDENCE_MAX) {
      return NextResponse.json({ error: "invalid_input", message: `Registry evidence must be text of at most ${REGISTRY_EVIDENCE_MAX} characters.`, retryable: false }, { status: 400 });
    }
    registryEvidence = reqBody.registryEvidence.trim() || null;
  }

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: tenantId } = await params;

  // F-104: the invite goes to the owner email and whoever holds it can set the password and own the tenant, so the applicant must have proven the
  // address is theirs (confirm link) - or the reviewer attests they confirmed it another way (phone, known contact); that attestation is audited.
  const emailGate = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { status: true, ownerEmailConfirmedAt: true } });
  const emailConfirmedOffline = reqBody?.emailConfirmedOffline === true;
  if (emailGate && emailGate.status === "pending" && !emailGate.ownerEmailConfirmedAt && !emailConfirmedOffline) {
    return NextResponse.json(
      { error: "owner_email_unconfirmed", message: "The applicant has not confirmed their email address yet. Ask them to use the link in the confirmation email, or tick that you confirmed the address with them another way.", retryable: false },
      { status: 409 }
    );
  }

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
        // Audit B-007: a soft-deleted pending application must not be approvable (it was: status flipped to active, an owner account
        // was created, the catalog seeded and the invite mailed for a tenant inside its deletion window).
        where: { id: tenantId, status: "pending", deletedAt: null },
        data: { status: "active", priceLockedAt: new Date(), trialEndsAt: trialEndFrom(new Date()) }, // DEC-1: 14-day trial, new tenants only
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
        throw new OwnerDetailsMissingError(tenantId);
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
          metadata: {
            ownerEmail: tenant.ownerEmail,
            checklist,
            ownerEmailConfirmation: emailGate?.ownerEmailConfirmedAt ? "link" : emailConfirmedOffline ? "offline_attested" : null,
            attestedAt: new Date().toISOString(),
            registryCheck: { evidence: registryEvidence, checkedBy: actor?.name ?? actor?.email ?? "platform-admin", checkedByUserId: actor?.id ?? null, checkedAt: new Date().toISOString() },
          },
        },
      });

      return { approved: true, ownerEmail: tenant.ownerEmail, ownerName: tenant.ownerName, subdomain: tenant.subdomain };
    });
  } catch (err) {
    // Any write above throwing rolls back the ENTIRE transaction — status/priceLockedAt, the
    // owner User, the seeded catalog/content and the AuditLog row all revert together.
    console.error(`Tenant approval transaction failed for ${tenantId}:`, err);
    if (err instanceof OwnerDetailsMissingError) {
      return NextResponse.json(
        {
          error: "owner_details_missing",
          message: "This application has no owner name or email, so it cannot be approved. Ask the applicant to reapply.",
          retryable: false,
        },
        { status: 422 }
      );
    }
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

  // SD-101: platform income is the monthly subscription. Create the platform-account Stripe Customer now (idempotent, best-effort: the
  // owner starts the subscription from /dashboard/billing, which creates the customer on demand if this call failed).
  try {
    const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, name: true, ownerEmail: true, stripeCustomerId: true } });
    if (t) await ensureStripeCustomer(getStripe(), t);
  } catch (err) {
    console.error(`Stripe customer creation failed after approving ${tenantId}:`, err instanceof Error ? err.message : "error");
  }

  try {
    await sendTenantInviteEmail({ tenantId, ...approvalResult });
  } catch (err) {
    // Post-commit side-effect failure: reported through the shared (redacting) reporter.
    reportError(err, { route: "super-admin/tenants/approve", tenantId, source: "server" });
    console.error(`Invite email failed to send for tenant ${tenantId}:`, err);
    try {
      await withPlatformContext((tx) =>
        tx.tenant.update({ where: { id: tenantId }, data: { inviteEmailFailedAt: new Date() } })
      );
    } catch (markErr) {
      console.error(`Failed to record inviteEmailFailedAt for tenant ${tenantId}:`, markErr);
    }
    return NextResponse.json({ success: true, warnings: ["invite_email_failed"] });
  }

  return NextResponse.json({ success: true });
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
