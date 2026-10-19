import type { Role, PlanTier } from "@prisma/client";
import { requireSession } from "./require-session";
import { requireTenantMatch } from "./require-tenant-match";
import { requireRole } from "./require-role";
import { requireMfa } from "./require-mfa";
import { requireEmailVerified } from "./require-email-verified";
import { requirePlan } from "./require-plan";
import { GuardError, type GuardContext, type GuardStep, type MfaContext } from "./types";

export { GuardError };
export type { GuardContext, GuardStep, MfaContext };

// Normalization note: requireSession/requireTenantMatch/requireRole/requireMfa all throw a
// GuardError on failure, but the underlying requirePlan() function (lib/guards/require-plan.ts)
// returns a boolean — kept that way because a locked-preview page render genuinely needs that
// boolean directly in some call sites. requirePlanStep (below) is what bridges this at the
// pipeline-composition layer: if requirePlan() returns false, requirePlanStep throws a
// GuardError with type "plan_required" and requiredPlan attached. Every composed guardXRoute()
// function's caller therefore only ever needs to handle ONE contract — catch GuardError, branch
// on .type — never a mix of thrown errors for five dimensions and a raw boolean for the sixth.

// ============================================================================
// GuardStep wrappers — thin adapters from each guard's own bespoke parameter
// list to the shared GuardStep signature, so pipeline arrays are homogeneous.
// ============================================================================

const requireSessionStep: GuardStep = async (ctx) => {
  const { session, freshMfaEnabled } = await requireSession(ctx.authConfig);
  ctx.session = session;
  ctx.freshMfaEnabled = freshMfaEnabled;
};

const requireTenantMatchStep: GuardStep = async (ctx) => {
  if (!ctx.session || !ctx.resolvedTenantId) return;
  await requireTenantMatch(ctx.session, ctx.resolvedTenantId);
};

const requireRoleStep: GuardStep = async (ctx) => {
  if (!ctx.session || !ctx.allowedRoles) return;
  await requireRole(ctx.session, ctx.allowedRoles);
};

const requireMfaStep: GuardStep = async (ctx) => {
  if (!ctx.session) return;
  await requireMfa(ctx.session, ctx.mfaContext, ctx.freshMfaEnabled);
};

const requireEmailVerifiedStep: GuardStep = async (ctx) => {
  if (!ctx.session) return;
  // Every current call site is hard: false, per this sub-module's own spec — email verification
  // is never a route-blocking gate in Module 3's scope.
  await requireEmailVerified(ctx.session, false);
};

const requirePlanStep: GuardStep = async (ctx) => {
  if (!ctx.minimumPlan || !ctx.resolvedTenantId) return;
  const ok = await requirePlan(ctx.resolvedTenantId, ctx.minimumPlan);
  if (!ok) {
    throw new GuardError("plan_required", "Tenant plan does not meet the minimum required for this route", {
      requiredPlan: ctx.minimumPlan,
    });
  }
};

// ============================================================================
// Pipeline arrays — literal, named, editable arrays, NOT hardcoded sequential
// await chains. This shape is load-bearing: Modules 5.4 and 5.5 later insert
// NEW guard steps into the MIDDLE of these exact arrays ("insert
// rejectIfImpersonating immediately after requireRole and before requireMfa,"
// "insert rejectIfTenantSuspended/rejectIfTenantDeleted after
// rejectIfImpersonating") — a true mid-pipeline insertion is only mechanically
// possible if the pipeline is a literal, indexable array a later module edits
// in place. Do not refactor these into a sequential `await` chain inside the
// composed functions' bodies below.
// ============================================================================

// Later modules (5.4, 5.5) insert new guard steps into this array at documented positions — this
// array's existence AND its literal, editable structure (not a hardcoded function body) is the
// mechanism that makes those later insertions possible. Do not refactor this into a sequential
// `await` chain.
export const DASHBOARD_GUARD_PIPELINE: GuardStep[] = [
  requireSessionStep,
  requireTenantMatchStep,
  requireRoleStep,
  requireMfaStep,
  requireEmailVerifiedStep,
  requirePlanStep,
];

// Later modules insert new guard steps into this array at documented positions — see the comment
// on DASHBOARD_GUARD_PIPELINE above. No requireTenantMatchStep/requirePlanStep — /super-admin has
// no tenant context ("n/a" in the guard table) and no plan-tier gate.
export const SUPER_ADMIN_GUARD_PIPELINE: GuardStep[] = [
  requireSessionStep,
  requireRoleStep,
  requireMfaStep,
  requireEmailVerifiedStep,
];

// Later modules insert new guard steps into this array at documented positions — see the comment
// on DASHBOARD_GUARD_PIPELINE above. Deliberately OMITS requireRoleStep (not an always-true
// allowlist) — any authenticated, tenant-matched user may reach /checkout regardless of role,
// per this sub-module's own spec. No requireMfaStep (not a gate at MVP) or requirePlanStep
// (checkout has no plan-tier gate).
export const CHECKOUT_GUARD_PIPELINE: GuardStep[] = [
  requireSessionStep,
  requireTenantMatchStep,
  requireEmailVerifiedStep,
];

// Later modules insert new guard steps into this array at documented positions — see the comment
// on DASHBOARD_GUARD_PIPELINE above. Same omissions as CHECKOUT_GUARD_PIPELINE, for the same
// reasons.
export const PROFILE_GUARD_PIPELINE: GuardStep[] = [
  requireSessionStep,
  requireTenantMatchStep,
  requireEmailVerifiedStep,
];

// ============================================================================
// Composed route-prefix-specific guard functions.
// ============================================================================

async function runPipeline(pipeline: GuardStep[], ctx: GuardContext): Promise<void> {
  // Short-circuit is total, including for steps with side effects (e.g. requireTenantMatchStep's
  // Session-row deletion): no subsequent step in the array executes for a request that already
  // failed an earlier one, even though the failing step already did its side-effecting work.
  for (const step of pipeline) {
    await step(ctx);
  }
}

export async function guardDashboardRoute(
  allowedRoles: Role[],
  resolvedTenantId: string,
  minimumPlan?: PlanTier,
  mfaContext?: MfaContext
): Promise<GuardContext> {
  // mfaContext is OPTIONAL and defaults to undefined — most /dashboard/* routes pass nothing
  // here, and requireMfaStep's own no-op-by-default behavior (requireMfa's context-undefined
  // branch) means omitting it is always safe. ONLY /dashboard/billing's own page-level guard
  // call and the staff-removal route's own guard call pass "dashboard-billing"/
  // "dashboard-staff-removal" here — the SHARED LAYOUT-level guardDashboardRoute call (Module
  // 6.1's shell) must NEVER pass a context here, since the shell wraps every route including
  // non-billing ones; passing a context at the shell level would incorrectly hard-block every
  // tenant_owner session from the entire Dashboard shell, not just the one route that's supposed
  // to be gated.
  const ctx: GuardContext = { authConfig: "tenant", resolvedTenantId, allowedRoles, minimumPlan, mfaContext };
  await runPipeline(DASHBOARD_GUARD_PIPELINE, ctx);
  return ctx;
}

export async function guardSuperAdminRoute(allowedRoles: Role[]): Promise<GuardContext> {
  const ctx: GuardContext = { authConfig: "platform", allowedRoles, mfaContext: "super-admin" };
  await runPipeline(SUPER_ADMIN_GUARD_PIPELINE, ctx);
  return ctx;
}

export async function guardCheckoutRoute(resolvedTenantId: string): Promise<GuardContext> {
  const ctx: GuardContext = { authConfig: "tenant", resolvedTenantId };
  await runPipeline(CHECKOUT_GUARD_PIPELINE, ctx);
  return ctx;
}

export async function guardProfileRoute(resolvedTenantId: string): Promise<GuardContext> {
  const ctx: GuardContext = { authConfig: "tenant", resolvedTenantId };
  await runPipeline(PROFILE_GUARD_PIPELINE, ctx);
  return ctx;
}

export { buildPlanUpgradeErrorResponse } from "./require-plan";
export { getMinimumPlanForRoute, PLAN_GATED_ROUTES } from "./plan-route-map";
