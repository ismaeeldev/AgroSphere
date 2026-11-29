import { NextRequest, NextResponse } from "next/server";
import { guardSelfServiceRoute } from "@/lib/guards/self-service";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { encrypt } from "@/lib/encryption";
import { MFA_PENDING_COOKIE_NAME, MFA_PENDING_COOKIE_OPTIONS } from "@/lib/mfa-pending-cookie";
import { generateTotpSecret, getTotpQrCodeUrl } from "@/lib/mfa";
import { withErrorHandling } from "@/lib/with-error-handling";

// Dashboard counterpart to app/api/platform/mfa/setup/route.ts — identical flow, shared
// lib/mfa.ts functions, different auth config (tenant, not platform).
async function handler(req: NextRequest) {
  // Full guard pipeline (sessionVersion revocation, subdomain tenant-match, read-only
  // impersonation, suspended/deleted tenant) — see lib/guards/self-service.ts.
  const guard = await guardSelfServiceRoute(req, "/dashboard/mfa/setup");
  if (!guard.ok) return guard.response;
  const session = guard.session;

  const secret = generateTotpSecret();
  const qrDataUrl = await getTotpQrCodeUrl(secret, session.user.email ?? session.user.id);

  const response = NextResponse.json({ qrDataUrl, secret });
  response.cookies.set(MFA_PENDING_COOKIE_NAME, encrypt(secret), MFA_PENDING_COOKIE_OPTIONS);
  return response;
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
