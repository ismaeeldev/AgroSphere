import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { subdomainRuleError } from "@/lib/reserved-subdomains";
import { withErrorHandling } from "@/lib/with-error-handling";

// SRS 2.2.1 ("or is manually created by the platform owner") / 2.8 (/super-admin/tenants/new, platform_owner). Creates the same
// `pending` Tenant row the public wizard creates, so the existing review -> approve flow (owner account, invite email, catalog and
// CMS seeding, price lock) is the ONE path to an active tenant. Owner-only, audited.
const createSchema = z.object({
  companyName: z.string().trim().min(2).max(120),
  subdomain: z.string().trim().toLowerCase().min(1).max(63),
  ownerName: z.string().trim().min(2).max(120),
  ownerEmail: z.string().trim().max(254).email(),
  businessCategory: z.string().trim().min(1).max(80),
  businessRegistrationNumber: z.string().trim().max(200).nullable().optional(),
  plan: z.enum(["startup", "standard", "business"]),
  restrictedUse: z.boolean().optional(),
});

async function handler(req: NextRequest) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardSuperAdminRoute(["platform_owner"]);
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const actor = guardCtx.session?.user;

  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (fieldErrors[String(i.path[0] ?? "_form")] ??= []).push(i.message);
    return NextResponse.json({ error: "validation_error", message: "One or more fields are invalid.", retryable: false, fieldErrors }, { status: 400 });
  }
  const input = parsed.data;

  const problem = subdomainRuleError(input.subdomain);
  if (problem) return NextResponse.json({ error: "subdomain_taken", message: problem, retryable: false }, { status: 409 });

  try {
    const tenantId = await withPlatformContext(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: input.companyName,
          subdomain: input.subdomain,
          businessCategory: input.businessCategory,
          businessRegistrationNumber: input.businessRegistrationNumber || null,
          ownerName: input.ownerName,
          ownerEmail: input.ownerEmail,
          plan: input.plan,
          status: "pending",
          pendingSince: new Date(),
          regulatoryReviewStatus: input.restrictedUse ? "pending" : "not_required",
        },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          actorNameSnapshot: actor?.name ?? actor?.email ?? "platform-admin",
          tenantId: null,
          action: AUDIT_ACTIONS.TENANT_CREATED_MANUAL,
          targetType: "Tenant",
          targetId: tenant.id,
          metadata: { subdomain: input.subdomain, plan: input.plan },
        },
      });
      return tenant.id;
    });
    return NextResponse.json({ ok: true, id: tenantId }, { status: 201 });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return NextResponse.json({ error: "subdomain_taken", message: "This subdomain is already taken.", retryable: false }, { status: 409 });
    }
    throw e;
  }
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
