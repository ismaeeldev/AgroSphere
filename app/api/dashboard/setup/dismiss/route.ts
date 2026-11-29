import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/tenant-auth";
import { withCsrfCheck } from "@/lib/csrf";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { dismissSetupChecklist } from "@/lib/setup-checklist-dismiss";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 6.2 — manual "Skip setup guide" dismiss action, tenant_owner/tenant_admin-only per the
// UI Reference. Reuses dismissSetupChecklist (lib/setup-checklist-dismiss.ts) — the SAME write
// path the automatic on-full-completion check uses, never a duplicate code path.
async function handler(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id || !session.user.tenantId) {
    return NextResponse.json({ error: "unauthenticated", message: "Not signed in.", retryable: false }, { status: 401 });
  }

  const tenantId = req.headers.get("x-tenant-id") ?? "";
  try {
    await guardDashboardRoute(["tenant_owner", "tenant_admin"], tenantId, undefined, undefined, req.method, "/api/dashboard/setup/dismiss");
  } catch (err) {
    if (err instanceof GuardError && err.type === "forbidden") {
      return NextResponse.json({ error: "forbidden", message: "Only the tenant owner or admin can dismiss the setup guide.", retryable: false }, { status: 403 });
    }
    // Impersonation (read_only_impersonation), suspended/deleted tenant, MFA and the rest keep their own status and
    // error code instead of being mislabelled as "not signed in".
    const mapped = guardErrorToResponse(err);
    if (mapped) return mapped;
    throw err;
  }

  await dismissSetupChecklist(tenantId);
  return NextResponse.json({ success: true });
}

// Tenant-scoped route (unlike the Marketing Site/Super Admin routes `null` is documented for in
// lib/csrf.ts) — resolve the real subdomain from proxy.ts's x-tenant-subdomain header hint so the
// CSRF Origin check validates against THIS tenant's subdomain, not the root domain.
export const POST = withErrorHandling(withCsrfCheck((req) => req.headers.get("x-tenant-subdomain"), handler));
