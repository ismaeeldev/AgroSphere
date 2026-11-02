import { NextRequest, NextResponse } from "next/server";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { prisma } from "@/lib/prisma";
import { PLAN_STORAGE_CAP_BYTES } from "@/lib/storage-quota";

// Module 6.4 — read-only usage/cap report, consumed by the product (and reusable by the
// category) create/edit form's client-side storage-quota pre-check, per the UI Reference's
// "fetched with the form" framing. This is a UX convenience ONLY — the real enforcement is
// checkStorageQuota, re-verified server-side on every upload route regardless of what this
// endpoint reports.
export async function GET(req: NextRequest) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardDashboardRoute(
      ["product_manager", "tenant_owner", "tenant_admin"],
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      "/dashboard/products"
    );
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const tenantId = guardCtx.resolvedTenantId!;

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { storageUsedBytes: true, plan: true } });
  if (!tenant) {
    return NextResponse.json({ error: "not_found", message: "Tenant not found.", retryable: false }, { status: 404 });
  }

  return NextResponse.json({
    usedBytes: Number(tenant.storageUsedBytes),
    capBytes: PLAN_STORAGE_CAP_BYTES[tenant.plan],
  });
}
