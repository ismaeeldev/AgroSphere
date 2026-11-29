import { NextRequest, NextResponse, after } from "next/server";
import { confirmPasswordReset, hashToken } from "@/lib/password-reset";
import { afterPasswordReset } from "@/lib/password-reset-service";
import { RESET_TOKEN_RE, resetFailureResponse } from "@/lib/password-reset-confirm";
import { withCsrfCheck } from "@/lib/csrf";
import { clientIp } from "@/lib/rate-limit/ip";
import { checkResetConfirmRateLimit, checkResetTokenAttempts, RESET_RATE_WINDOW_SECONDS } from "@/lib/reset-rate-limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { getCachedTenant } from "@/lib/tenant-cache";
import { withErrorHandling } from "@/lib/with-error-handling";

// Tenant-scoped password-reset confirm (SRS 5.1.9 points 2/3) for dashboard staff and storefront customers. The token must belong
// to a user of THIS host's tenant: a platform token or another store's token answers "invalid". Success revokes every session,
// does not sign the user in (they sign in with the new password and, if enrolled, their authenticator code), writes the audit row
// and queues the "password changed" notice.
async function handler(req: NextRequest) {
  const ip = clientIp(req.headers);
  if (!(await checkResetConfirmRateLimit(ip))) {
    return rateLimitedResponse(RESET_RATE_WINDOW_SECONDS, "Too many requests. Please try again later.") as NextResponse;
  }
  const body = await req.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token : undefined;
  const newPassword = typeof body?.newPassword === "string" ? body.newPassword : undefined;
  const subdomain = req.headers.get("x-tenant-subdomain");

  if (!token || !newPassword || !subdomain) {
    return NextResponse.json({ error: "Invalid request", message: "Invalid request", retryable: false }, { status: 400 });
  }
  if (!RESET_TOKEN_RE.test(token)) return resetFailureResponse({ ok: false, reason: "invalid" });

  // Same bounds as customer signup (8-128): the confirm route is the only place a reset password is set, so enforce it server-side too.
  if (newPassword.length < 8 || newPassword.length > 128) {
    return NextResponse.json({ error: "validation_error", message: "Password must be 8-128 characters.", retryable: false }, { status: 400 });
  }

  const tenant = await getCachedTenant(subdomain);
  if (!tenant || tenant.isDeleted || tenant.status !== "active") return resetFailureResponse({ ok: false, reason: "invalid" });

  if (!(await checkResetTokenAttempts(hashToken(token)))) {
    return rateLimitedResponse(RESET_RATE_WINDOW_SECONDS, "Too many attempts with this link. Request a new one.") as NextResponse;
  }

  const result = await confirmPasswordReset(token, newPassword, { kind: "tenant", tenantId: tenant.tenantId });
  if (!result.ok) return resetFailureResponse(result);

  after(() => afterPasswordReset(result, { subdomain, ip }));
  return NextResponse.json({ ok: true });
}

export const POST = withErrorHandling(withCsrfCheck((req) => req.headers.get("x-tenant-subdomain"), handler));
