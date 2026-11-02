import type { PlanTier } from "@/lib/plans";

// Module 11.3 - "Talk to a Field Officer" CTA resolution, exact precedence (pure; unit-testable):
//   (1) Nearby Help visibility DISABLED (Module 9.6)                  -> support email fallback, never Nearby Help
//   (2) visibility enabled but plan-ineligible (Startup, Module 10.3) -> support email fallback, never the locked page
//   (3) visibility enabled AND plan-eligible (Standard+)              -> /nearby-help
// No supportEmail on the fallback path -> null (CTA omitted entirely).
export type FieldOfficerCta = { kind: "nearby-help"; href: "/nearby-help" } | { kind: "support-email"; href: string; email: string } | null;

export function resolveFieldOfficerCta(input: {
  nearbyHelpEnabled: boolean;
  plan: PlanTier;
  supportEmail: string | null | undefined;
}): FieldOfficerCta {
  const planEligible = input.plan === "standard" || input.plan === "business";
  if (input.nearbyHelpEnabled && planEligible) return { kind: "nearby-help", href: "/nearby-help" };
  const email = input.supportEmail?.trim();
  if (!email) return null;
  return { kind: "support-email", href: `mailto:${email}`, email };
}
