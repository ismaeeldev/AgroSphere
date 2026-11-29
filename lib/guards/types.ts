import type { Role, PlanTier } from "@prisma/client";
import type { Session } from "next-auth";

// Shared across all guard functions and pipeline steps (lib/guards/index.ts).

export type GuardErrorType =
  | "unauthenticated"
  | "forbidden"
  | "tenant_mismatch"
  | "mfa_required"
  | "plan_required"
  | "read_only_impersonation"
  | "tenant_suspended"
  | "tenant_deleted";

export class GuardError extends Error {
  type: GuardErrorType;
  // Present only for type: "plan_required" — the minimum plan the route actually requires, per
  // SRS 5.23's {error, requiredPlan} contract.
  requiredPlan?: PlanTier;
  // Present only for type: "mfa_required" — where to redirect for enrollment.
  redirectTo?: string;

  constructor(type: GuardErrorType, message: string, extra?: { requiredPlan?: PlanTier; redirectTo?: string }) {
    super(message);
    this.type = type;
    this.requiredPlan = extra?.requiredPlan;
    this.redirectTo = extra?.redirectTo;
  }
}

/** How long a platform session's TOTP proof (Session.mfaVerifiedAt) counts for enrolled accounts; afterwards a fresh login with a code is required. */
export const PLATFORM_MFA_SESSION_TTL_SECONDS = 24 * 60 * 60;

export type MfaContext = "super-admin" | "dashboard-billing" | "dashboard-staff-removal" | "dashboard-refund";

// The context every GuardStep in a pipeline array receives. Individual fields are populated by
// the composed guardXRoute() functions (lib/guards/index.ts) before the pipeline runs.
export type GuardContext = {
  authConfig: "tenant" | "platform";
  resolvedTenantId?: string; // the tenant resolved for the current subdomain (Module 3.2) — required for guardDashboardRoute/guardCheckoutRoute/guardProfileRoute, absent for guardSuperAdminRoute
  allowedRoles?: Role[]; // absent for CHECKOUT_GUARD_PIPELINE/PROFILE_GUARD_PIPELINE, which deliberately omit requireRoleStep
  minimumPlan?: PlanTier;
  mfaContext?: MfaContext;
  // Populated by requireSessionStep (the first step in every pipeline) and read by later steps
  // in the SAME request — this is the shared-read optimization step 4 describes: sessionVersion
  // and mfaEnabled are fetched together in requireSessionStep's single query, so requireMfaStep
  // can reuse mfaEnabled without a second database round-trip.
  session?: Session;
  freshMfaEnabled?: boolean;
  // Platform sessions: this session completed TOTP (Session.mfaVerifiedAt within PLATFORM_MFA_SESSION_TTL_SECONDS).
  mfaVerified?: boolean;
  // Module 5.4 — the current request's HTTP method. guardDashboardRoute defaults this to "GET"
  // when the caller omits it (e.g. a Server Component layout/page render, which has no real HTTP
  // verb the way a Route Handler's `req.method` does) — a fail-SAFE default, never fail-open:
  // "GET" is non-mutating, so an omitted method under an active impersonation session still
  // correctly lets a read-only page render proceed, while any caller that DOES have a real
  // method (every mutating Route Handler) must pass it explicitly to get rejectIfImpersonating's
  // actual enforcement. A Server Action has no HTTP method at all, which is exactly why
  // rejectIfImpersonating must ALSO be called explicitly as that Server Action's own first line
  // — see lib/guards/reject-if-impersonating.ts's doc comment; this field only covers the Route
  // Handler case.
  method?: string;
  // Module 5.5 — the current request's pathname, used by rejectIfTenantSuspended/
  // rejectIfTenantDeleted to check the exact allowlist (/dashboard/login, /dashboard/billing, and
  // (for suspended only) an exact-match order-fulfillment status-transition route Module 6 must
  // register here — see lib/guards/reject-if-tenant-suspended.ts's doc comment). Optional and
  // undefined-safe like `method`: a caller that omits it is treated as "no path to allowlist
  // against," which correctly blocks by default rather than fail-open.
  path?: string;
};

export type GuardStep = (ctx: GuardContext) => Promise<void>;
