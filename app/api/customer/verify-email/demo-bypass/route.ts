import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/auth-db";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { isCustomerOnlyRoles } from "@/lib/auth/tenant-credentials";
import { apiError, resolveCustomerApiTenant } from "@/lib/storefront/customer-api";
import { isDemoTenantSubdomain } from "@/lib/diagnosis/demo-limit";
import { withErrorHandling } from "@/lib/with-error-handling";

// DEMO STORE ONLY. The demo's mail is redirected to a platform inbox (lib/demo/email-policy.ts), so a visitor can never click a
// verification link. This lets the signed-in demo customer mark their OWN account verified. Any other store gets a 404, an
// anonymous caller gets 401, and nothing but the caller's own customer-only account is touched.
async function handler(req: NextRequest) {
  const tenant = await resolveCustomerApiTenant(req);
  if (!tenant || !isDemoTenantSubdomain(tenant.subdomain)) return apiError(404, "not_found", "Not found.");
  const customer = await getStorefrontCustomer(tenant.tenantId);
  if (!customer) return apiError(401, "unauthorized", "Please sign in first.");

  const done = await withTenantContext(tenant.tenantId, async (tx) => {
    const user = await tx.user.findFirst({ where: { id: customer.id, tenantId: tenant.tenantId }, select: { id: true, roles: true } });
    if (!user || !isCustomerOnlyRoles(user.roles)) return false;
    await tx.user.update({ where: { id: user.id }, data: { emailVerified: new Date() } });
    return true;
  });
  if (!done) return apiError(403, "forbidden", "This account cannot be verified this way.");
  return NextResponse.json({ ok: true });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
