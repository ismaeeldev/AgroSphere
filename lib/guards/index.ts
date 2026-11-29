import type { Role, PlanTier } from "@prisma/client";
import { requireSession } from "./require-session";
import { requireTenantMatch } from "./require-tenant-match";
import { requireRole } from "./require-role";
import { requireMfa } from "./require-mfa";
import { requireEmailVerified } from "./require-email-verified";
import { requirePlan } from "./require-plan";
import { getFeatureKeyForRoute } from "./plan-route-map";
import { guardTenantFor } from "./session-guard-data";
import { rejectIfImpersonating } from "./reject-if-impersonating";
import { rejectIfTenantSuspended } from "./reject-if-tenant-suspended";
import { rejectIfTenantDeleted } from "./reject-if-tenant-deleted";
import { GuardError, type GuardContext, type GuardStep, type MfaContext } from "./types";

export { GuardError };
export type { GuardContext, GuardStep, MfaContext };
export { rejectIfImpersonating, rejectIfTenantSuspended, rejectIfTenantDeleted };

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
  const { session, freshMfaEnabled, mfaVerified } = await requireSession(ctx.authConfig);
  ctx.session = session;
  ctx.freshMfaEnabled = freshMfaEnabled;
  ctx.mfaVerified = mfaVerified;
};

const requireTenantMatchStep: GuardStep = async (ctx) => {
  if (!ctx.session) return;
  // 16.1 sweep: a missing/empty tenant header (middleware bypassed, CVE-2025-29927 class) must DENY,
  // not silently skip the tenant-match and plan steps. Fail closed.
  if (!ctx.resolvedTenantId) {
    throw new GuardError("tenant_mismatch", "No resolved tenant for this request", { redirectTo: "/dashboard/login" });
  }
  await requireTenantMatch(ctx.session, ctx.resolvedTenantId);
};

const requireRoleStep: GuardStep = async (ctx) => {
  if (!ctx.session || !ctx.allowedRoles) return;
  // Module 5.4: an impersonation session's roles are the ADMIN's own (platform_owner/
  // platform_staff), never a tenant role like tenant_owner — checking allowedRoles (always
  // tenant roles for a Dashboard route) against them would incorrectly 403 every impersonating
  // admin. The admin already passed a role check ONCE, at impersonation LAUNCH time
  // (guardSuperAdminRoute(["platform_owner","platform_staff"]) on the impersonate route) —
  // re-checking a different role dimension here would be a category error, not a second,
  // stronger check. rejectIfImpersonatingStep (below, later in this same pipeline) is what
  // actually bounds what an impersonation session may do; this step simply doesn't apply to it.
  if (ctx.session.user.isImpersonation) return;
  await requireRole(ctx.session, ctx.allowedRoles);
};

// Module 5.4 — inserted immediately after requireRoleStep and before requireMfaStep, per SRS
// 2.2.2a's exact specified position. Only actually enforces anything for mutating HTTP methods
// (see reject-if-impersonating.ts); GET/HEAD requests, and every non-impersonation session, pass
// through as a no-op.
const rejectIfImpersonatingStep: GuardStep = (ctx) => {
  if (!ctx.session) return Promise.resolve();
  rejectIfImpersonating(ctx.session, ctx.method ?? "GET");
  return Promise.resolve();
};

// Module 5.5 — inserted immediately AFTER rejectIfImpersonatingStep, per that sub-module's own
// explicit ordering requirement: a MUTATING impersonation request must already be rejected by
// rejectIfImpersonatingStep (with the correct read_only_impersonation error) before it would ever
// reach these two steps' own impersonation bypass — ordering here is load-bearing, not
// incidental. Both steps internally no-op for an impersonation session on every method including
// GET, per SRS 2.2.2a edge case (b).
const rejectIfTenantSuspendedStep: GuardStep = async (ctx) => {
  if (!ctx.session) return;
  await rejectIfTenantSuspended(ctx.session, ctx.path);
};

const rejectIfTenantDeletedStep: GuardStep = async (ctx) => {
  if (!ctx.session) return;
  await rejectIfTenantDeleted(ctx.session, ctx.path);
};

const requireMfaStep: GuardStep = async (ctx) => {
  if (!ctx.session) return;
  await requireMfa(ctx.session, ctx.mfaContext, ctx.freshMfaEnabled, ctx.mfaVerified);
};

const requireEmailVerifiedStep: GuardStep = async (ctx) => {
  if (!ctx.session) return;
  // Every current call site is hard: false, per this sub-module's own spec — email verification
  // is never a route-blocking gate in Module 3's scope.
  await requireEmailVerified(ctx.session, false);
};

const requirePlanStep: GuardStep = async (ctx) => {
  if (!ctx.minimumPlan || !ctx.resolvedTenantId) return;
  // Module 13.1: a path-bearing call resolves its Feature Gating Matrix key so matrix edits take effect on the next check.
  const featureKey = ctx.path ? getFeatureKeyForRoute(ctx.path) : undefined;
  const known = ctx.session ? guardTenantFor(ctx.session, ctx.resolvedTenantId)?.plan : undefined;
  const ok = await requirePlan(ctx.resolvedTenantId, ctx.minimumPlan, featureKey, known as PlanTier | undefined);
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
//
// Module 5.4 inserted rejectIfImpersonatingStep HERE, immediately after requireRoleStep and
// before requireMfaStep, per SRS 2.2.2a's exact specified pipeline position. A future reader of
// Module 3.3 in isolation should know this array grew after 3.3 considered itself "complete" —
// Module 5.5 then inserted its own suspended/deleted-tenant rejection steps immediately after
// rejectIfImpersonatingStep, per that sub-module's explicit ordering requirement (a mutating
// impersonation request must be rejected by rejectIfImpersonatingStep's read_only_impersonation
// error FIRST, before these two steps' own impersonation bypass would otherwise let it through).
export const DASHBOARD_GUARD_PIPELINE: GuardStep[] = [
  requireSessionStep,
  requireTenantMatchStep,
  requireRoleStep,
  rejectIfImpersonatingStep,
  rejectIfTenantSuspendedStep,
  rejectIfTenantDeletedStep,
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
  mfaContext?: MfaContext,
  method?: string,
  path?: string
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
  //
  // method is likewise OPTIONAL — defaults to "GET" inside GuardContext/rejectIfImpersonatingStep
  // (see types.ts's doc comment) when the caller is a Server Component render with no real HTTP
  // verb. Every mutating Route Handler under /dashboard/* MUST pass its own req.method here to
  // get rejectIfImpersonating's actual enforcement — this is a standing rule for every future
  // Dashboard-mutating-route sub-module, documented in PROJECT-STATE.md.
  //
  // path is OPTIONAL — every Route Handler under /dashboard/* MUST pass its own resolved pathname
  // here to get rejectIfTenantSuspended/rejectIfTenantDeleted's exact-path allowlist check
  // (/dashboard/login, /dashboard/billing, and Module 6's eventual order-fulfillment route) — a
  // second standing rule alongside method, documented in PROJECT-STATE.md.
  const ctx: GuardContext = { authConfig: "tenant", resolvedTenantId, allowedRoles, minimumPlan, mfaContext, method, path };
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
