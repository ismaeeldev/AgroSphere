import type { PlanTier } from "@prisma/client";
import { prisma } from "../prisma";
import { getFeatureFlag } from "../billing/feature-flags";
import { resolveTenantFlagOverride } from "../platform-settings/flag-overrides";
import { memoFlag } from "./flag-memo";

// Seventh dimension of SRS 5.1.2's pipeline. Ordered comparison (startup < standard < business),
// not equality — a business-tier tenant checked against a "standard" minimum must pass.
const PLAN_RANK: Record<PlanTier, number> = {
  startup: 0,
  standard: 1,
  business: 2,
};

// Re-reads the tenant's plan fresh. This guard only ever has a tenantId on hand (the resolved/
// session tenant), not a subdomain, so it queries Tenant.plan directly rather than forcing an
// unnecessary tenantId->subdomain->cache round trip through Module 3.2's getCachedTenant — this
// is still the same underlying Tenant row that cache would return, read via the ordinary
// RLS-subject client since Tenant itself has no RLS policy (it's the tenant-isolation ROOT, not
// a tenant-scoped child table — see Module 2.6's schema comment). SRS 5.10's "caching is
// acceptable here since plan changes trigger invalidation" framing applies to Module 3.2's own
// subdomain-keyed cache, which a future route handler reading the plan from an already-resolved
// subdomain context may use instead; this guard's direct-tenantId path doesn't go through it.
//
// Returns a boolean, not a throw — callers need different behavior (locked-preview render for
// pages vs. a JSON error for API routes); see buildPlanUpgradeErrorResponse below for the
// API-route shape, and lib/guards/index.ts's requirePlanStep for the pipeline-composition
// normalization into a thrown GuardError.
//
// Module 13.1: when `featureKey` is given, the editable Feature Gating Matrix (FeatureFlag, read through the global-per-tier
// `featureFlag:{tier}:{featureKey}` cache that every matrix write invalidates) is authoritative for the TENANT'S OWN tier; the plan-rank
// comparison is only the fallback when no flag row exists. The tenant's tier itself is still read fresh here on every call.
export async function requirePlan(tenantId: string, minimumPlan: PlanTier, featureKey?: string, knownPlan?: PlanTier): Promise<boolean> {
  // knownPlan = the live plan already read for this request's session (same query as the revocation check); otherwise read it here.
  const tenant = knownPlan ? { plan: knownPlan } : await prisma.tenant.findUnique({ where: { id: tenantId }, select: { plan: true } });
  if (!tenant) return false;
  if (featureKey) {
    // Module 13.3 follow-up: a per-tenant override, else a rollout percent, wins over the tier default (null = neither is set).
    // Independent reads started together (override/rollout and the tier flag): the flag read does not depend on the override result.
    const [ov, flag] = await memoFlag(`${tenantId}:${tenant.plan}:${featureKey}`, () => Promise.all([resolveTenantFlagOverride(tenantId, featureKey), getFeatureFlag(tenant.plan, featureKey)]));
    if (ov) return ov.enabled;
    if (flag) return flag.enabled;
  }
  return PLAN_RANK[tenant.plan] >= PLAN_RANK[minimumPlan];
}

// Exact shape from SRS 5.23's API contract — field names and value format are load-bearing,
// since Module 1.6's already-built frontend error-handling code expects this exact shape to
// route the error to the right UI behavior.
export function buildPlanUpgradeErrorResponse(
  requiredPlan: PlanTier
): { error: "plan_upgrade_required"; requiredPlan: PlanTier } {
  return { error: "plan_upgrade_required", requiredPlan };
}
