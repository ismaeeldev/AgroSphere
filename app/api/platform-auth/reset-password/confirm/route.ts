import { NextRequest, NextResponse, after } from "next/server";
import { confirmPasswordReset, hashToken } from "@/lib/password-reset";
import { afterPasswordReset } from "@/lib/password-reset-service";
import { RESET_TOKEN_RE, resetFailureResponse } from "@/lib/password-reset-confirm";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { clientIp } from "@/lib/rate-limit/ip";
import { checkResetConfirmRateLimit, checkResetTokenAttempts, RESET_RATE_WINDOW_SECONDS } from "@/lib/reset-rate-limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { validatePlatformPassword } from "@/lib/auth/platform-password-policy";
import { withErrorHandling } from "@/lib/with-error-handling";

// Platform password-reset confirm. Only a token issued to a platform_owner / platform_staff account is accepted here (a tenant
// user's token answers "invalid"). The password change never touches mfaEnabled / mfaSecret: sign-in still asks for the TOTP code.
async function handler(req: NextRequest) {
  const ip = clientIp(req.headers);
  if (!(await checkResetConfirmRateLimit(ip))) {
    return rateLimitedResponse(RESET_RATE_WINDOW_SECONDS, "Too many requests. Please try again later.") as NextResponse;
  }
  const body = await req.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token : undefined;
  const newPassword = typeof body?.newPassword === "string" ? body.newPassword : undefined;

  if (!token || !newPassword) {
    return NextResponse.json({ error: "Invalid request", message: "Invalid request", retryable: false }, { status: 400 });
  }
  if (!RESET_TOKEN_RE.test(token)) return resetFailureResponse({ ok: false, reason: "invalid" });

  // One platform password policy (12-128 chars, <= 72 UTF-8 bytes for bcrypt, local common-password denylist): lib/auth/platform-password-policy.ts.
  const pwCheck = validatePlatformPassword(newPassword);
  if (!pwCheck.ok) {
    return NextResponse.json({ error: "validation_error", message: pwCheck.message, retryable: false }, { status: 400 });
  }

  if (!(await checkResetTokenAttempts(hashToken(token)))) {
    return rateLimitedResponse(RESET_RATE_WINDOW_SECONDS, "Too many attempts with this link. Request a new one.") as NextResponse;
  }

  const result = await confirmPasswordReset(token, newPassword, { kind: "platform" });
  if (!result.ok) return resetFailureResponse(result);

  after(() => afterPasswordReset(result, { subdomain: null, ip }));
  return NextResponse.json({ ok: true });
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
