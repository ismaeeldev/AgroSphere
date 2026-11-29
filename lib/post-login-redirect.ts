import type { Role } from "@prisma/client";
import { isValidRedirectTarget } from "./redirect-validation";

const PLATFORM_ROLES: Role[] = ["platform_owner", "platform_staff"];
const TENANT_STAFF_ROLES: Role[] = [
  "tenant_owner",
  "tenant_admin",
  "order_manager",
  "finance_manager",
  "product_manager",
  "content_manager",
];

// Post-login destination, per SRS 5.1.3's exact 4-point priority order:
//   (a) any platform role -> /super-admin, UNCONDITIONALLY — takes priority over any
//       requestedRedirect, since a platform account should never land on a tenant-scoped page
//       even if one was somehow requested. Checked FIRST, before any tenant-role branch runs —
//       this is a genuine priority order, not "usually correct": a user holding both a platform
//       role AND a tenant role (shouldn't occur per SRS 0.5's role model, but checked here
//       defensively) still lands on /super-admin.
//   (b) any tenant-staff role -> /dashboard/setup if onboarding is incomplete, else /dashboard.
//   (c) otherwise (customer, or field_officer — not a login role at MVP per SRS 0.5, falls
//       through here harmlessly since it never actually authenticates) -> the validated
//       requestedRedirect, or / if none/invalid.
//
// `roles` (plural, array) — matches session.user.roles/User.roles' naming across Module 3.1/3.3's
// code and SRS 0.6's schema. Never name this parameter `role` (singular).
export function getPostLoginDestination(params: {
  roles: Role[];
  requestedRedirect?: string | null;
  // Callers default this to `true` (the safe failure mode: an onboarded owner seeing
  // /dashboard/setup unnecessarily beats silently never surfacing onboarding). The real checklist
  // gating lives on /dashboard itself (app/(dashboard)/dashboard/page.tsx redirects to setup only
  // while the plan-adjusted checklist is incomplete and undismissed), so the login flow stays as is.
  onboardingIncomplete?: boolean;
}): string {
  const { roles, requestedRedirect, onboardingIncomplete = true } = params;

  if (roles.some((r) => PLATFORM_ROLES.includes(r))) {
    return "/super-admin";
  }

  if (roles.some((r) => TENANT_STAFF_ROLES.includes(r))) {
    return onboardingIncomplete ? "/dashboard/setup" : "/dashboard";
  }

  if (isValidRedirectTarget(requestedRedirect)) {
    return requestedRedirect;
  }

  return "/";
}

// Usage pattern Module 4/6's real login page will replicate, after a successful sign-in:
//
//   const destination = getPostLoginDestination({
//     roles: session.user.roles,
//     requestedRedirect: searchParams.get("redirect"), // raw, unvalidated — validated INSIDE getPostLoginDestination
//     onboardingIncomplete: true, // until Module 6 wires the real check
//   });
//   redirect(destination);
//
// platform-auth.ts's own sign-in flow NEVER calls this with a requestedRedirect at all — per
// point 4's unconditional /super-admin destination, the platform login page (Module 5.1) should
// simply redirect to "/super-admin" directly, never reading or honoring a ?redirect= param in
// the first place. This is enforced by construction (the platform login flow never reads the
// param), not by a runtime check inside this function that could be bypassed or forgotten.

// Module 13 (flows): platform return URL. An expired/missing platform session sends the visitor to
// /super-admin/login?returnTo=<the console page they asked for>. Only same-origin console paths are honoured
// (never a tenant page, an API path, an auth page or a protocol-relative/absolute URL), so the post-login destination stays inside
// /super-admin and the SRS 5.1.3 rule "a platform account never lands on a tenant-scoped page" still holds.
const PLATFORM_RETURN_BLOCKED = ["/super-admin/login", "/super-admin/403", "/super-admin/accept-invite", "/super-admin/reset-password", "/super-admin/forgot-password", "/super-admin/mfa-setup"];

export function safePlatformReturnTo(raw: string | null | undefined): string | null {
  if (!isValidRedirectTarget(raw)) return null;
  const path = raw.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  // SA-A-13: dot-segments (also percent-encoded) resolve OUTSIDE the console once the browser normalises them ("/super-admin/../dashboard").
  if (/(^|\/)(\.|%2e){1,2}(\/|$)/i.test(path) || path.includes("\\") || /%5c/i.test(path)) return null;
  if (path !== "/super-admin" && !path.startsWith("/super-admin/")) return null;
  if (PLATFORM_RETURN_BLOCKED.some((b) => path === b || path.startsWith(b + "/"))) return null;
  return raw;
}

export function platformLoginUrl(returnPath?: string | null): string {
  const back = safePlatformReturnTo(returnPath);
  return back ? `/super-admin/login?returnTo=${encodeURIComponent(back)}` : "/super-admin/login";
}

export function platformMfaSetupUrl(base: string | undefined, returnPath?: string | null): string {
  const target = base && base.startsWith("/super-admin/mfa-setup") ? base : "/super-admin/mfa-setup";
  const back = safePlatformReturnTo(returnPath);
  return back && !target.includes("?") ? `${target}?returnTo=${encodeURIComponent(back)}` : target;
}
