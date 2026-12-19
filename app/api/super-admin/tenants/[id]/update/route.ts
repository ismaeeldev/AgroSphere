import { NextRequest, NextResponse } from "next/server";
import { enforceCustomPagesCapAfterPlanChange } from "@/lib/cms/custom-pages";
import { getTierLimits, overQuotaFor } from "@/lib/billing/tier-limits";
import { z } from "zod";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withPlatformContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import { invalidateTenantCache } from "@/lib/tenant-cache";
import { revalidateTag } from "next/cache";
import { storefrontChromeCacheTag } from "@/lib/storefront/chrome-data";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { enforceStepUp } from "@/lib/guards/step-up";
import { syncPlanChangeToStripe, syncTenantPriceToStripe } from "@/lib/billing/plan-change";
import { demoProtectedResponse } from "@/lib/demo/protect";
import { withErrorHandling } from "@/lib/with-error-handling";

// Only these 4 fields are editable per SRS 2.2.1a — subdomain is deliberately NOT in this schema
// at all (not merely unvalidated), so a direct POST attempt to change it has no code path that
// could apply it, not just a UI-level omission.
const updateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  businessCategory: z.string().trim().min(1).max(200).optional(),
  businessRegistrationNumber: z.string().trim().max(200).nullable().optional(),
  plan: z.enum(["startup", "standard", "business"]).optional(),
  customPriceOverride: z
    .number()
    .positive()
    .max(100000)
    .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, "max 2 decimal places")
    .nullable()
    .optional(),
  reason: z.string().trim().optional(),
  // SD-207/SD-119: a downgrade that leaves staff seats or storage above the new plan cap is refused unless the operator acknowledges it.
  acknowledgeOverQuota: z.boolean().optional(),
  // F-609: an admin downgrade of a tenant that is billed through a subscription switches features off at once while Stripe keeps charging the old
  // price until the period ends. It is refused unless the operator confirms "apply now" with a reason (the tenant can instead schedule it from Billing).
  applyNow: z.boolean().optional(),
});

const DOWNGRADE_RANK = { startup: 0, standard: 1, business: 2 } as const;

async function handler(req: NextRequest, ...args: unknown[]) {
  let guardCtx: GuardContext;
  try {
    // platform_owner-ONLY, per SRS 2.8's explicit route-map entry for /super-admin/tenants/[id]/edit
    // — platform_staff may VIEW the tenant detail page but may not submit this edit.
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
  if (body && typeof body === "object" && "subdomain" in body) {
    return NextResponse.json(
      { error: "subdomain_immutable", message: "A tenant's subdomain cannot be changed.", retryable: false },
      { status: 400 }
    );
  }
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_input", message: "One or more fields are invalid.", retryable: false },
      { status: 400 }
    );
  }
  const input = parsed.data;

  // 5a's status restrictions. Hard-deleted tenants (hardDeletedAt set) are treated as not found.
  const existing = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      name: true,
      businessCategory: true,
      businessRegistrationNumber: true,
      plan: true,
      subdomain: true,
      isDemo: true,
      status: true,
      customPriceOverride: true,
      customPriceOverrideReason: true,
      hardDeletedAt: true,
      priceLockedAt: true,
      staffSeatsUsed: true,
      storageUsedBytes: true,
      stripeSubscriptionId: true,
    },
  });
  if (!existing || existing.hardDeletedAt) {
    return NextResponse.json(
      { error: "not_found", message: "Tenant not found.", retryable: false },
      { status: 404 }
    );
  }
  if (existing.status === "pending") {
    return NextResponse.json(
      {
        error: "tenant_not_active",
        message: "Pending applications are reviewed via the approve/reject workflow, not this edit form.",
        retryable: false,
      },
      { status: 400 }
    );
  }

  const planChanging = input.plan !== undefined && input.plan !== existing.plan;
  const settingCustomPrice = input.customPriceOverride !== undefined && input.customPriceOverride !== null;
  // SD-207 (A-002): over-quota downgrade guard. Limits come from the live feature matrix (F-610), the same source as the DB seat trigger.
  if (planChanging && input.plan && input.acknowledgeOverQuota !== true) {
    const ORDER = { startup: 0, standard: 1, business: 2 } as const;
    if (ORDER[input.plan] < ORDER[existing.plan]) {
      // F-610: limits from the live feature matrix, same resolver as the self-service downgrade.
      const over = overQuotaFor(await getTierLimits(input.plan), existing.staffSeatsUsed, existing.storageUsedBytes);
      if (over.length > 0) {
        return NextResponse.json(
          { error: "downgrade_over_quota", message: `This tenant exceeds the ${input.plan} plan limits (${over.join("; ")}). Existing data is kept read-only and new invites/uploads are blocked. Re-submit with acknowledgeOverQuota to confirm.`, retryable: false, over },
          { status: 409 }
        );
      }
    }
  }

  // F-609: see applyNow in the schema.
  if (planChanging && input.plan && !existing.isDemo && existing.stripeSubscriptionId && DOWNGRADE_RANK[input.plan] < DOWNGRADE_RANK[existing.plan]) {
    if (input.applyNow !== true) {
      return NextResponse.json(
        { error: "downgrade_apply_now_required", message: "This tenant is billed through a subscription. Changing the plan here switches the features off immediately, but Stripe keeps charging the higher price until the period ends. Ask the owner to schedule the downgrade from Billing, or confirm Apply now and give a reason.", retryable: false },
        { status: 409 }
      );
    }
    if ((input.reason ?? "").length < 10 || (input.reason ?? "").length > 500) {
      return NextResponse.json({ error: "invalid_reason", message: "Give a reason of 10 to 500 characters for applying the downgrade now.", retryable: false }, { status: 400 });
    }
  }

  // Module 15.4: the demo tenant's plan is locked to business forever and it never carries a negotiated price.
  if (existing.isDemo && (planChanging || settingCustomPrice)) return demoProtectedResponse();

  // Reason required whenever customPriceOverride is being SET (not required to clear it), per
  // SRS 2.2.1a — same minimum-meaningful-content bar as Module 5.2's rejection reason (10-500
  // chars trimmed; "non-empty" alone would permit a defeating 1-character reason).
  // Clearing an existing override (without a plan change, which resets it anyway) also needs a reason.
  const clearingOverride =
    input.customPriceOverride === null && existing.customPriceOverride !== null && !planChanging;
  if (settingCustomPrice || clearingOverride) {
    const reason = input.reason ?? "";
    if (reason.length < 10 || reason.length > 500) {
      return NextResponse.json(
        { error: "invalid_reason", message: "Reason must be between 10 and 500 characters.", retryable: false },
        { status: 400 }
      );
    }
  }

  // Module 13.1 (RX5): changing a plan or setting/clearing a custom price override moves money, so it needs a fresh MFA step-up
  // (same helper as the other billing routes). Plain profile edits (name/category/registration number) do not.
  if (planChanging || settingCustomPrice || clearingOverride) {
    const denied = enforceStepUp(req, actor?.id);
    if (denied) return denied;
  }

  const changes: { field: string; before: string | number | null; after: string | number | null }[] = [];
  const data: Record<string, unknown> = {};

  if (input.name !== undefined && input.name !== existing.name) {
    changes.push({ field: "name", before: existing.name, after: input.name });
    data.name = input.name;
  }
  if (input.businessCategory !== undefined && input.businessCategory !== existing.businessCategory) {
    changes.push({ field: "businessCategory", before: existing.businessCategory, after: input.businessCategory });
    data.businessCategory = input.businessCategory;
  }
  if (
    input.businessRegistrationNumber !== undefined &&
    input.businessRegistrationNumber !== existing.businessRegistrationNumber
  ) {
    changes.push({
      field: "businessRegistrationNumber",
      before: existing.businessRegistrationNumber,
      after: input.businessRegistrationNumber,
    });
    data.businessRegistrationNumber = input.businessRegistrationNumber;
  }

  if (planChanging) {
    changes.push({ field: "plan", before: existing.plan, after: input.plan ?? null });
    data.plan = input.plan;
    // PAY-7: a support plan change replaces any scheduled self-service downgrade; leaving it set made applyPendingPlanChange flip the plan to the stale target at period end.
    data.pendingPlan = null;
    data.pendingPlanAcknowledgedOverQuota = false;

    // Grandfathered-pricing interaction, per SRS 2.2.1a exactly: a plan change with no
    // customPriceOverride re-locks priceLockedAt at the new plan's CURRENT list price (the price
    // itself is always derived live from lib/plans.ts by plan tier, never stored separately —
    // priceLockedAt is only the timestamp that price was locked at); a plan change WITH
    // customPriceOverride locks at that custom value instead.
    if (settingCustomPrice) {
      changes.push({
        field: "customPriceOverride",
        before: existing.customPriceOverride ? Number(existing.customPriceOverride) : null,
        after: input.customPriceOverride ?? null,
      });
      data.customPriceOverride = input.customPriceOverride;
      data.customPriceOverrideReason = input.reason;
      data.priceLockedAt = new Date();
    } else {
      // Live Plan.listPrice (editable at /super-admin/billing), NOT the static lib/plans.ts defaults.
      const planRow = await prisma.plan.findUnique({ where: { tier: input.plan! }, select: { listPrice: true } });
      const listPrice = planRow ? Number(planRow.listPrice) : null;
      data.customPriceOverride = null;
      data.customPriceOverrideReason = null;
      data.priceLockedAt = new Date();
      changes.push({ field: "priceLockedAt", before: existing.priceLockedAt ? existing.priceLockedAt.toISOString() : null, after: `re-locked at $${listPrice}/mo list price` });
    }
  } else if (settingCustomPrice) {
    // customPriceOverride set WITHOUT a plan change — still a valid negotiated-deal override on
    // the tenant's current plan.
    changes.push({
      field: "customPriceOverride",
      before: existing.customPriceOverride ? Number(existing.customPriceOverride) : null,
      after: input.customPriceOverride ?? null,
    });
    data.customPriceOverride = input.customPriceOverride;
    data.customPriceOverrideReason = input.reason;
    data.priceLockedAt = new Date();
  } else if (input.customPriceOverride === null) {
    // Explicit clear.
    if (existing.customPriceOverride !== null) {
      changes.push({ field: "customPriceOverride", before: Number(existing.customPriceOverride), after: null });
      data.customPriceOverride = null;
      data.customPriceOverrideReason = null;
      // Price reverts to the plan's current list price — re-lock now, as a plan change does.
      data.priceLockedAt = new Date();
    }
  }

  if (changes.length === 0) {
    return NextResponse.json({ success: true, changes: [] });
  }

  // Compare-and-set on the plan we READ: two concurrent plan/price edits (double click, two admins) can no longer both
  // succeed on a stale "before" (wrong audit trail + a Stripe sync that disagrees with the stored plan). The loser gets a 409 and reloads.
  const moneyEdit = planChanging || settingCustomPrice || clearingOverride;
  const applied = await withPlatformContext(async (tx) => {
    const res = await tx.tenant.updateMany({ where: { id: tenantId, ...(moneyEdit ? { plan: existing.plan } : {}) }, data });
    if (res.count !== 1) return false;
    await tx.auditLog.create({
      data: {
        actorUserId: actor?.id ?? null,
        actorNameSnapshot: actor?.name ?? actor?.email ?? "platform-admin",
        tenantId: null,
        action: AUDIT_ACTIONS.TENANT_EDITED,
        targetType: "Tenant",
        targetId: tenantId,
        metadata: { changes, reason: input.reason ?? null },
      },
    });
    return true;
  });
  if (!applied) {
    return NextResponse.json(
      { error: "conflict", message: "This tenant was changed by someone else a moment ago. Reload and try again.", retryable: false },
      { status: 409 }
    );
  }

  // QA16a: Module 3.2's tenant cache carries `plan` (storefront bundles/diagnose gating reads it) for up to 45s; evict on a plan change
  // (SRS 5.10: plan changes trigger invalidation) so the gate flips on the very next request. Best-effort: a Redis failure = wait out the TTL.
  if (planChanging) await invalidateTenantCache(existing.subdomain).catch((err) => console.error(`Tenant cache invalidation failed after plan change for ${tenantId}:`, err));
  if (planChanging) await enforceCustomPagesCapAfterPlanChange(tenantId, { id: null, name: "system:super-admin-plan-change" }); // 17.13: unpublish excess custom pages

  // SF-A: the storefront chrome (header/footer/tab-title store name) is cached 60s; a rename shows on the next request instead.
  if (input.name !== undefined && input.name !== existing.name) { try { revalidateTag(storefrontChromeCacheTag(tenantId), { expire: 0 }); } catch { /* best effort: the 60s window still applies */ } }

  // Module 13.1: a plan change also moves the platform-account Stripe subscription (upgrade prorates now, downgrade from next period).
  // Best-effort: the plan change above is committed; a Stripe failure is reported, never turned into a 500.
  let stripeSync: Awaited<ReturnType<typeof syncPlanChangeToStripe>> | null = null;
  if (planChanging && input.plan) stripeSync = await syncPlanChangeToStripe(tenantId, existing.plan, input.plan).catch(() => ({ synced: false as const, reason: "stripe_error" as const }));

  // A custom price override set/cleared WITHOUT a plan change still has to reach the subscription (applies from the next period).
  else if (changes.some((c) => c.field === "customPriceOverride")) {
    stripeSync = await syncTenantPriceToStripe(tenantId, "relock").catch(() => ({ synced: false as const, reason: "stripe_error" as const }));
  }

  return NextResponse.json({ success: true, changes, ...(stripeSync?.reason === "stripe_error" ? { billingSyncPending: true } : {}) });
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
