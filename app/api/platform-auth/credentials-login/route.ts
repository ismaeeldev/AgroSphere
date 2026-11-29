import { NextRequest, NextResponse } from "next/server";
import { isRecoveryCodeShape } from "@/lib/mfa-recovery";
import { platformCredentialsLogin } from "@/lib/auth/platform-credentials";
import { platformSessionCookie } from "@/lib/auth/platform-auth";
import { totpLockedBody } from "@/lib/mfa";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { clientIp } from "@/lib/rate-limit/ip";
import { runLoginAttempt } from "@/lib/rate-limit/login-guard";
import { writeAuthEvent } from "@/lib/audit/auth-events";
import { withErrorHandling } from "@/lib/with-error-handling";

// Platform (admin.agrosphere.com) credentials login — see lib/auth/platform-auth.ts for why this
// exists as a plain route instead of NextAuth's built-in Credentials provider flow.
async function POSTImpl(req: NextRequest) {
  const body = await req.json().catch(() => null);
  // One canonical form BEFORE the per-account backoff key and the lookup: otherwise "Admin@x.co" and "admin@x.co" are two
  // counters (a case variant would dodge the backoff) and a capitalised email typed on a phone would not find the account.
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : undefined;
  const password = typeof body?.password === "string" ? body.password : undefined;
  const totp = typeof body?.totp === "string" && body.totp.trim() ? body.totp.trim() : undefined;

  if (!email || !password || email.length > 254 || password.length > 200 || (totp !== undefined && !/^\d{6}$/.test(totp) && !isRecoveryCodeShape(totp))) {
    return NextResponse.json({ error: "Invalid credentials", message: "Invalid credentials", retryable: false }, { status: 400 });
  }

  // Module 14.1: per-IP ceiling + per-account+IP progressive backoff (429 before the password is evaluated).
  let result = { ok: false } as Awaited<ReturnType<typeof platformCredentialsLogin>>;
  const guarded = await runLoginAttempt("platform", email, clientIp(req.headers), async () => {
    result = await platformCredentialsLogin(email, password, totp);
    // A correct password that merely still needs its first TOTP code is not a failed attempt (no backoff); a wrong code is.
    return result.ok || (!!result.mfaRequired && !totp);
  });
  if ("throttled" in guarded) {
    await writeAuthEvent({ event: "login_locked_out", scope: "platform", email, detail: { by: "ip_or_backoff" } });
    return guarded.throttled as NextResponse;
  }
  if (!result.ok && result.throttled) {
    await writeAuthEvent({ event: "login_locked_out", scope: "platform", email, detail: { by: "mfa_lockout" } });
    return NextResponse.json(totpLockedBody(result.throttled.retryAfterSeconds), { status: 429, headers: { "Retry-After": String(result.throttled.retryAfterSeconds) } });
  }
  if (!result.ok && result.mfaRequired) {
    if (totp) await writeAuthEvent({ event: "mfa_failed", scope: "platform", email });
    return NextResponse.json(
      totp
        ? { error: "invalid_code", message: "Incorrect code — try again.", retryable: true, mfaRequired: true }
        : { error: "mfa_code_required", message: "Enter the 6-digit code from your authenticator app.", retryable: false, mfaRequired: true },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (!result.ok) {
    await writeAuthEvent({ event: "login_failed", scope: "platform", email });
    return NextResponse.json({ error: "Invalid credentials", message: "Invalid credentials", retryable: false }, { status: 401 });
  }

  await writeAuthEvent({ event: "login_success", scope: "platform", email, detail: { mfa: Boolean(totp) } });
  const response = NextResponse.json({ ok: true });
  response.cookies.set(platformSessionCookie.name, result.sessionToken, {
    ...platformSessionCookie.options,
    expires: result.expires,
  });
  return response;
}

// Login CSRF: a cross-origin form post could otherwise sign the victim into an attacker-chosen platform account. withCsrfCheck(PLATFORM_ONLY)
// accepts only the platform host / root origin (the matcher excludes /api/platform-auth from proxy.ts, so this is the only origin gate).
export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, POSTImpl as never));
