import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { auth as platformAuth } from "@/lib/auth/platform-auth";
import { withCsrfCheck } from "@/lib/csrf";
import { withPlatformContext } from "@/lib/auth-db";
import { checkMfaVerifyRateLimit } from "@/lib/mfa";

// Re-enrollment entry point ("I lost my phone") — requires the user to re-prove their password
// before this route flips mfaEnabled back to false, which is what lets the page's "already
// enabled" gate fall through to the first-time enrollment UI again. Without this re-auth step,
// anyone with a hijacked, already-authenticated browser session (no password needed) could
// silently downgrade MFA protection on the account — the whole point of a hard MFA gate is
// defeated if disabling it doesn't itself require re-proving identity.
async function handler(req: NextRequest) {
  const session = await platformAuth();
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "unauthenticated", message: "Not signed in.", retryable: false },
      { status: 401 }
    );
  }

  // Same account-level rate limit as code verification — a password re-auth endpoint is just as
  // real a brute-force surface as the TOTP check itself.
  const rateLimit = await checkMfaVerifyRateLimit(session.user.id);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error: "rate_limited",
        message: "Too many attempts. Try again later.",
        retryable: true,
        retryAfterSeconds: rateLimit.retryAfterSeconds,
      },
      { status: 429 }
    );
  }

  const body = await req.json().catch(() => null);
  const password = typeof body?.password === "string" ? body.password : undefined;
  if (!password) {
    return NextResponse.json(
      { error: "validation", message: "Enter your password to continue.", retryable: false },
      { status: 400 }
    );
  }

  const user = await withPlatformContext((tx) =>
    tx.user.findUnique({ where: { id: session.user.id }, select: { passwordHash: true } })
  );
  const valid = user?.passwordHash ? await bcrypt.compare(password, user.passwordHash) : false;
  if (!valid) {
    return NextResponse.json(
      { error: "invalid_credentials", message: "Incorrect password.", retryable: true },
      { status: 401 }
    );
  }

  await withPlatformContext((tx) =>
    tx.user.update({ where: { id: session.user.id }, data: { mfaEnabled: false, mfaSecret: null } })
  );

  return NextResponse.json({ ok: true });
}

export const POST = withCsrfCheck(null, handler);
