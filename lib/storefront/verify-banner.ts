// Module 7.5 — the email-verification banner's dismissal flag (see
// components/storefront/auth/EmailVerificationBanner.tsx for the full persistence rationale).
// Client-readable, not httpOnly: it carries no secret, only "this user dismissed the reminder at T".

export const VERIFY_BANNER_DISMISS_COOKIE = "agrosphere.verify-banner-dismissed";

/** Upper bound on a single dismissal even if the browser keeps session cookies alive (session restore). */
export const VERIFY_BANNER_DISMISS_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** true if `cookieValue` is a dismissal by THIS user within the last 24h. Never throws. */
export function isVerifyBannerDismissed(cookieValue: string | undefined, userId: string, now = Date.now()): boolean {
  if (!cookieValue) return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(cookieValue);
  } catch {
    return false;
  }
  const sep = decoded.lastIndexOf(":");
  if (sep <= 0) return false;
  if (decoded.slice(0, sep) !== userId) return false;
  const at = Number(decoded.slice(sep + 1));
  if (!Number.isFinite(at) || at > now + 60_000) return false;
  return now - at < VERIFY_BANNER_DISMISS_MAX_AGE_MS;
}
