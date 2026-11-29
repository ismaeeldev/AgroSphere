import type { PlanTier, Role } from "@prisma/client";
import { NAV_MIN_PLAN, getVisibleNavSections, type NavSection } from "@/lib/dashboard-nav";

// Presentation-only companion to getVisibleNavSections (which stays untouched). Lists the sections
// a role WOULD see if the tenant were on a higher plan, so the sidebar can show an honest
// "locked" affordance instead of hiding that the feature exists. The target page itself renders
// the existing PlanLockedPreview, so following the link is always safe.
export interface LockedNavSection extends NavSection {
  requiredPlan: PlanTier;
}

export function getLockedNavSections(roles: Role[], plan: PlanTier | undefined): LockedNavSection[] {
  if (plan === undefined) return [];
  const visible = new Set(getVisibleNavSections(roles, plan).map((s) => s.key));
  return getVisibleNavSections(roles, "business")
    .filter((s) => !visible.has(s.key) && NAV_MIN_PLAN[s.key])
    .map((s) => ({ ...s, requiredPlan: NAV_MIN_PLAN[s.key] as PlanTier }));
}

export function planLabel(plan: PlanTier | undefined): string {
  return plan ? plan.charAt(0).toUpperCase() + plan.slice(1) : "Plan";
}
