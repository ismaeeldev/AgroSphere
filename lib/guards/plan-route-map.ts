import type { PlanTier } from "@prisma/client";

// Exact plan-tier gate route table, per this sub-module's spec — cross-checked field-by-field
// against SRS 5.1.12/5.23. A route NOT listed here has no plan gate (callers simply omit
// minimumPlan when composing their guard call).
export const PLAN_GATED_ROUTES: { prefix: string; minimumPlan: PlanTier; featureKey?: string }[] = [
  // Standard minimum
  { prefix: "/dashboard/agents", minimumPlan: "standard", featureKey: "field-officers" },
  { prefix: "/dashboard/discounts", minimumPlan: "standard", featureKey: "discounts" },
  // "/dashboard/finance" advanced actions only — the base Finance view is available to every
  // plan (SRS 5.1.12); this entry gates the advanced-actions sub-path specifically, not the
  // whole /dashboard/finance tree. Module 6.6's own route-level guard call is what actually
  // distinguishes "basic view" vs. "advanced action" — this map entry documents the minimum for
  // the advanced-action routes under this prefix.
  { prefix: "/dashboard/finance/advanced", minimumPlan: "standard", featureKey: "finance-full" },
  { prefix: "/dashboard/bundles", minimumPlan: "standard", featureKey: "growth-utilities" },
  { prefix: "/dashboard/volume-pricing", minimumPlan: "standard", featureKey: "growth-utilities" },
  { prefix: "/dashboard/abandoned-cart", minimumPlan: "standard", featureKey: "growth-utilities" },
  { prefix: "/dashboard/back-in-stock", minimumPlan: "standard", featureKey: "growth-utilities" },
  { prefix: "/dashboard/audit-log", minimumPlan: "standard", featureKey: "staff-audit-log" },
  { prefix: "/dashboard/audit", minimumPlan: "standard", featureKey: "staff-audit-log" }, // Module 12.7 (prefix match is exact-or-"/", so no clash with audit-log)
  { prefix: "/nearby-help", minimumPlan: "standard", featureKey: "field-officers" },
  { prefix: "/field-officers", minimumPlan: "standard", featureKey: "field-officers" }, // /field-officers/[id]

  // Business minimum
  { prefix: "/dashboard/ai", minimumPlan: "business", featureKey: "ai-chatbot" }, // /dashboard/ai/*
  { prefix: "/dashboard/analytics", minimumPlan: "business", featureKey: "advanced-analytics" },
  { prefix: "/chatbot", minimumPlan: "business", featureKey: "ai-chatbot" },
  { prefix: "/api/chat", minimumPlan: "business", featureKey: "ai-chatbot" },
  { prefix: "/api/diagnose", minimumPlan: "business", featureKey: "image-diagnosis" },
];

export function getMinimumPlanForRoute(pathname: string): PlanTier | undefined {
  const match = PLAN_GATED_ROUTES.find(
    (r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`)
  );
  return match?.minimumPlan;
}

// Module 13.1: the Feature Gating Matrix key backing a gated route (undefined = rank-only gate).
export function getFeatureKeyForRoute(pathname: string): string | undefined {
  const match = PLAN_GATED_ROUTES.find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`));
  return match?.featureKey;
}
