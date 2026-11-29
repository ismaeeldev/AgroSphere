// F-011: the platform inbox that receives lead, application and support alerts.
// In production there is NO placeholder fallback: a missing PLATFORM_OWNER_NOTIFICATION_EMAIL returns null, so
// callers fail visibly (the send throws or is logged) instead of quietly mailing an address nobody monitors.
// Development keeps a placeholder so local runs work without configuration.
const DEV_PLACEHOLDER = "owner@agrosphere.com";

export function platformInbox(env: Record<string, string | undefined> = process.env): string | null {
  const configured = (env.PLATFORM_OWNER_NOTIFICATION_EMAIL ?? "").trim();
  if (configured) return configured;
  return env.NODE_ENV === "production" ? null : DEV_PLACEHOLDER;
}
