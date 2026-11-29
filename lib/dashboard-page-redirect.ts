import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { GuardError, type GuardErrorType } from "@/lib/guards/types";
import { mfaRequiredUrl } from "@/lib/dashboard-login-redirect";

// Module 9 (flows): the ONE mapping from a page-level GuardError to its landing page, shared by every
// module-9 server-component guard so none of them can drift:
//   forbidden                        -> /dashboard/403
//   tenant_suspended / tenant_deleted -> /tenant-suspended (NEVER /dashboard/login: that bounces signed-in staff
//                                        back to the dashboard and is a redirect chain for a blocked tenant)
//   anything else (unauthenticated, tenant_mismatch, ...) -> /dashboard/login, carrying ?returnTo=<page> when the
//                                        page is a real dashboard path (the login page re-validates it).

export function loginRedirectTarget(pathname: string | null | undefined): string {
  const p = pathname ?? "";
  const ok = p.startsWith("/dashboard/") && p.length > 11 && !p.startsWith("//") && !p.includes("\\") && !/^\/dashboard\/(login|403|accept-invite)/.test(p);
  return ok ? `/dashboard/login?returnTo=${encodeURIComponent(p)}` : "/dashboard/login";
}

export function guardErrorTarget(type: GuardErrorType, pathname: string | null | undefined): string {
  if (type === "forbidden") return "/dashboard/403";
  // SRS 5.1.2 MFA table: a tenant_owner without MFA is sent to a clear enrolment prompt (not silently to /dashboard/account),
  // carrying the gated page as returnTo so they land back on it after enrolling and signing in again.
  if (type === "mfa_required") return mfaRequiredUrl(pathname);
  if (type === "tenant_suspended" || type === "tenant_deleted") return "/tenant-suspended";
  return loginRedirectTarget(pathname);
}

/** Unauthenticated page request: login with the requested page as the return URL. */
export async function redirectToLogin(): Promise<never> {
  redirect(loginRedirectTarget((await headers()).get("x-pathname")));
}

/** Redirect for a page guard's GuardError (rethrows anything that is not a GuardError). */
export async function redirectForGuardError(err: unknown): Promise<never> {
  if (!(err instanceof GuardError)) throw err;
  redirect(guardErrorTarget(err.type, (await headers()).get("x-pathname")));
}
