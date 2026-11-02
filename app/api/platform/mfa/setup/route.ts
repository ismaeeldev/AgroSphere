import { NextResponse } from "next/server";
import { auth as platformAuth } from "@/lib/auth/platform-auth";
import { withCsrfCheck } from "@/lib/csrf";
import { encrypt } from "@/lib/encryption";
import { MFA_PENDING_COOKIE_NAME, MFA_PENDING_COOKIE_OPTIONS } from "@/lib/mfa-pending-cookie";
import { generateTotpSecret, getTotpQrCodeUrl } from "@/lib/mfa";

// Generates a new TOTP secret + QR code for first-time enrollment OR a post-reset re-enrollment
// — this route never checks mfaEnabled itself; the page-level "already enrolled" gate (and the
// password-reauth-gated /api/platform/mfa/reset route) are what decide whether calling this is
// appropriate for a given visit. The secret is held ENCRYPTED in a short-lived cookie, never
// written to User.mfaSecret until /api/platform/mfa/verify confirms the user actually captured
// it correctly.
async function handler() {
  const session = await platformAuth();
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "unauthenticated", message: "Not signed in.", retryable: false },
      { status: 401 }
    );
  }

  const secret = generateTotpSecret();
  const qrDataUrl = await getTotpQrCodeUrl(secret, session.user.email ?? session.user.id);

  const response = NextResponse.json({ qrDataUrl, secret });
  // The secret is ALSO returned in the JSON body (for the page's "manual entry" fallback text,
  // a standard TOTP-enrollment UX courtesy when a user can't scan a QR code) — but the value the
  // verify route actually trusts is the encrypted cookie, never anything the client could have
  // tampered with in a resubmitted request body.
  response.cookies.set(MFA_PENDING_COOKIE_NAME, encrypt(secret), MFA_PENDING_COOKIE_OPTIONS);
  return response;
}

export const POST = withCsrfCheck(null, handler);
