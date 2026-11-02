import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCsrfCheck } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withPlatformContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { getPlanSummary } from "@/lib/plans";

// Only these 4 fields are editable per SRS 2.2.1a — subdomain is deliberately NOT in this schema
// at all (not merely unvalidated), so a direct POST attempt to change it has no code path that
// could apply it, not just a UI-level omission.
const updateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  businessCategory: z.string().trim().min(1).max(200).optional(),
  businessRegistrationNumber: z.string().trim().max(200).nullable().optional(),
  plan: z.enum(["startup", "standard", "business"]).optional(),
  customPriceOverride: z.number().positive().nullable().optional(),
  reason: z.string().trim().optional(),
});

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
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_input", message: "One or more fields are invalid.", retryable: false },
      { status: 400 }
    );
  }
  const input = parsed.data;

  // 5a's status restrictions. Note: hardDeletedAt does not exist yet (Module 5.5's job, not yet
  // built as of this sub-module) — the 404-for-hard-deleted branch this spec names cannot be
  // implemented until that field exists; left out honestly rather than inventing a field
  // speculatively that 5.5 would then have to reconcile against its own actual deletion model.
  const existing = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      name: true,
      businessCategory: true,
      businessRegistrationNumber: true,
      plan: true,
      status: true,
      customPriceOverride: true,
      customPriceOverrideReason: true,
    },
  });
  if (!existing) {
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

  // Reason required whenever customPriceOverride is being SET (not required to clear it), per
  // SRS 2.2.1a — same minimum-meaningful-content bar as Module 5.2's rejection reason (10-500
  // chars trimmed; "non-empty" alone would permit a defeating 1-character reason).
  if (settingCustomPrice) {
    const reason = input.reason ?? "";
    if (reason.length < 10 || reason.length > 500) {
      return NextResponse.json(
        { error: "invalid_reason", message: "Reason must be between 10 and 500 characters.", retryable: false },
        { status: 400 }
      );
    }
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
      const listPrice = getPlanSummary().find((p) => p.tier === input.plan)?.price ?? null;
      data.customPriceOverride = null;
      data.customPriceOverrideReason = null;
      data.priceLockedAt = new Date();
      changes.push({ field: "priceLockedAt", before: "previous", after: `re-locked at $${listPrice}/mo list price` });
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
    }
  }

  if (changes.length === 0) {
    return NextResponse.json({ success: true, changes: [] });
  }

  await withPlatformContext(async (tx) => {
    await tx.tenant.update({ where: { id: tenantId }, data });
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
  });

  return NextResponse.json({ success: true, changes });
}

export const POST = withCsrfCheck(null, handler);
