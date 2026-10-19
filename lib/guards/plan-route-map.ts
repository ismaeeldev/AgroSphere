import type { PlanTier } from "@prisma/client";

// Exact plan-tier gate route table, per this sub-module's spec — cross-checked field-by-field
// against SRS 5.1.12/5.23. A route NOT listed here has no plan gate (callers simply omit
// minimumPlan when composing their guard call).
export const PLAN_GATED_ROUTES: { prefix: string; minimumPlan: PlanTier }[] = [
  // Standard minimum
  { prefix: "/dashboard/agents", minimumPlan: "standard" },
  { prefix: "/dashboard/discounts", minimumPlan: "standard" },
  // "/dashboard/finance" advanced actions only — the base Finance view is available to every
  // plan (SRS 5.1.12); this entry gates the advanced-actions sub-path specifically, not the
  // whole /dashboard/finance tree. Module 6.6's own route-level guard call is what actually
  // distinguishes "basic view" vs. "advanced action" — this map entry documents the minimum for
  // the advanced-action routes under this prefix.
  { prefix: "/dashboard/finance/advanced", minimumPlan: "standard" },
  { prefix: "/dashboard/bundles", minimumPlan: "standard" },
  { prefix: "/dashboard/volume-pricing", minimumPlan: "standard" },
  { prefix: "/dashboard/abandoned-cart", minimumPlan: "standard" },
  { prefix: "/dashboard/back-in-stock", minimumPlan: "standard" },
  { prefix: "/dashboard/audit-log", minimumPlan: "standard" },
  { prefix: "/nearby-help", minimumPlan: "standard" },
  { prefix: "/field-officers", minimumPlan: "standard" }, // /field-officers/[id]

  // Business minimum
  { prefix: "/dashboard/ai", minimumPlan: "business" }, // /dashboard/ai/*
  { prefix: "/dashboard/analytics", minimumPlan: "business" },
  { prefix: "/chatbot", minimumPlan: "business" },
  { prefix: "/api/chat", minimumPlan: "business" },
  { prefix: "/api/diagnose", minimumPlan: "business" },
];

export function getMinimumPlanForRoute(pathname: string): PlanTier | undefined {
  const match = PLAN_GATED_ROUTES.find(
    (r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`)
  );
  return match?.minimumPlan;
}
