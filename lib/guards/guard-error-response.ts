import { NextResponse } from "next/server";
import { GuardError } from "./types";
import { buildPlanUpgradeErrorResponse } from "./require-plan";

// API-route counterpart to app/(platform)/layout.tsx's page-level GuardError-to-redirect
// translation — a route handler can't redirect() the way a Server Component page can, so a
// GuardError thrown by guardSuperAdminRoute() here must become a JSON error response in the
// project's standard {error, message, retryable} shape instead. Established here (Module 5.2,
// the first API route under /api/super-admin/*) for every later Module 5 route to reuse rather
// than reimplementing this translation per file.
export function guardErrorToResponse(err: unknown): NextResponse | null {
  if (!(err instanceof GuardError)) return null;

  switch (err.type) {
    case "unauthenticated":
      return NextResponse.json(
        { error: "unauthenticated", message: "Not signed in.", retryable: false },
        { status: 401 }
      );
    case "forbidden":
      return NextResponse.json(
        { error: "forbidden", message: "You don't have permission to perform this action.", retryable: false },
        { status: 403 }
      );
    case "mfa_required":
      return NextResponse.json(
        { error: "mfa_required", message: "Multi-factor authentication is required.", retryable: false },
        { status: 403 }
      );
    case "read_only_impersonation":
      return NextResponse.json(
        { error: "read_only_impersonation", message: "This session is read-only (impersonation mode).", retryable: false },
        { status: 403 }
      );
    case "tenant_suspended":
      return NextResponse.json(
        { error: "tenant_suspended", message: "This tenant's account is currently suspended.", retryable: false },
        { status: 403 }
      );
    case "tenant_deleted":
      return NextResponse.json(
        { error: "tenant_deleted", message: "This tenant's account is no longer active.", retryable: false },
        { status: 403 }
      );
    // Module 6.6 — the first plan-gated API routes (/api/dashboard/discounts/*). SRS 5.23's exact
    // {error: "plan_upgrade_required", requiredPlan} contract (buildPlanUpgradeErrorResponse),
    // plus message/retryable so it also satisfies the standard ApiError shape parseApiError checks.
    case "plan_required": {
      const requiredPlan = err.requiredPlan ?? "standard";
      return NextResponse.json(
        {
          ...buildPlanUpgradeErrorResponse(requiredPlan),
          message: `This feature requires the ${requiredPlan.charAt(0).toUpperCase()}${requiredPlan.slice(1)} plan or higher.`,
          retryable: false,
        },
        { status: 403 }
      );
    }
    default:
      return NextResponse.json(
        { error: "forbidden", message: "Request could not be authorized.", retryable: false },
        { status: 403 }
      );
  }
}
