import type { Role, PlanTier } from "@prisma/client";
import type { Session } from "next-auth";

// Shared across all guard functions and pipeline steps (lib/guards/index.ts).

export type GuardErrorType =
  | "unauthenticated"
  | "forbidden"
  | "tenant_mismatch"
  | "mfa_required"
  | "plan_required";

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

export type MfaContext = "super-admin" | "dashboard-billing" | "dashboard-staff-removal";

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
};

export type GuardStep = (ctx: GuardContext) => Promise<void>;
