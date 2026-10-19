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
  // TODO(Module 6): this is a placeholder hook until Module 6 defines the real tenant-onboarding-
  // checklist-completion check. Every call site MUST default this to `true`, never `false`, when
  // Module 6's real check isn't available yet — `true`'s failure mode (an onboarded tenant_owner
  // seeing /dashboard/setup unnecessarily) is a minor inconvenience; `false`'s failure mode
  // (silently never surfacing critical onboarding steps, e.g. Stripe Connect setup, to a
  // tenant_owner who actually needs them) is a worse, silent failure. Do not default to `false`
  // here even though it may read as the more "neutral" choice at a glance.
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
