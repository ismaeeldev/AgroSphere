import type { PlanTier } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "./auth-db";

// Module 6.2 (SRS 3.2) — Onboarding & Setup Checklist. The checklist is adapted to the tenant's
// ACTUAL plan tier, never a fixed step count: Startup = 3 steps, Standard = 4 (adds "field
// officer"), Business = 5 (adds "RAG document"). Every step's `isComplete` is DERIVED LIVE from
// real underlying data on every call — there is no separately-stored "stepXComplete" flag that
// could drift out of sync with reality. See getApplicableSetupSteps below.

export type SetupStepKey =
  | "connect-stripe"
  | "add-first-product"
  | "upload-branding"
  | "add-field-officer"
  | "upload-rag-document";

export interface SetupStep {
  key: SetupStepKey;
  title: string;
  description: string;
  href: string;
  isComplete: boolean;
}

// Live-derived completion signals for a single tenant, fetched once per render and reused across
// every applicable step's isComplete computation (never a per-step round trip).
export interface SetupCompletionSignals {
  stripeOnboardingComplete: boolean;
  hasProduct: boolean;
  hasCustomizedTheme: boolean;
  hasFieldOfficer: boolean;
  hasRagDocument: boolean;
}

/**
 * Fetches the live completion signals every setup step derives from. Scoped to a single tenant
 * via withTenantContext (RLS), so every COUNT() query below is implicitly tenant-isolated.
 *
 * FORWARD-REFERENCE GAPS (honest, documented, not faked):
 *  - `TenantTheme` does not exist in the schema yet (Module 9 builds the theme editor that will
 *    add it, per this sub-module's spec note that `customizedAt` is a NEW field this sub-module
 *    would add to that model). Since the model itself doesn't exist, "Upload logo/brand colors"
 *    can never be satisfied by a real query right now — hasCustomizedTheme is hardcoded false
 *    rather than querying a model/table that does not exist.
 *  - (Resolved in Module 9.1: hasFieldOfficer is now a live OfficerTenantListing count.) Formerly:
 *    hasFieldOfficer is hardcoded false, never a fake/invented table.
 *  - `TenantDocument` DOES already exist in the schema (added in Module 2.6) — the "Upload first
 *    RAG document" step is a REAL COUNT(TenantDocument) query, not a gap.
 */
export async function getSetupCompletionSignals(tenantId: string): Promise<SetupCompletionSignals> {
  // Five independent counts/reads, each in its own RLS-scoped tenant context and run concurrently (the Tenant row has no RLS: plain read).
  const [tenant, productCount, ragDocumentCount, officerListingCount, theme] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { stripeOnboardingComplete: true } }),
    withTenantContext(tenantId, (tx) => tx.product.count({ where: { tenantId, isActive: true, archivedAt: null } })),
    withTenantContext(tenantId, (tx) => tx.tenantDocument.count({ where: { tenantId } })),
    // Module 9.1: a live count of this tenant's own listings (any state), never a stored flag.
    withTenantContext(tenantId, (tx) => tx.officerTenantListing.count({ where: { tenantId } })),
    // TenantTheme now exists (Module 9.6): customizedAt is set once any brand field leaves its seeded default.
    withTenantContext(tenantId, (tx) => tx.tenantTheme.findUnique({ where: { tenantId }, select: { customizedAt: true } })),
  ]);

  return {
    stripeOnboardingComplete: tenant?.stripeOnboardingComplete ?? false,
    hasProduct: productCount > 0,
    // Resolved: was hardcoded false (TenantTheme did not exist yet), which made the "Upload logo & brand colors" step
    // impossible to complete, so no store could ever finish the checklist or trigger its auto-dismiss.
    hasCustomizedTheme: !!theme?.customizedAt,
    hasFieldOfficer: officerListingCount > 0,
    hasRagDocument: ragDocumentCount > 0,
  };
}

/**
 * Pure function: the plan-adjusted step list (Startup=3, Standard=4, Business=5), each step's
 * isComplete computed directly from `signals` (never cached, never a stored flag). Call this with
 * freshly-fetched signals on every render — it performs no I/O itself.
 */
export function getApplicableSetupSteps(plan: PlanTier, signals: SetupCompletionSignals): SetupStep[] {
  const steps: SetupStep[] = [
    {
      key: "connect-stripe",
      title: "Connect Stripe",
      description: "Link your Stripe account to receive payouts. Stripe charges about 2.9% + 30c per card sale; AgroSphere adds no fee.",
      href: "/dashboard/billing",
      isComplete: signals.stripeOnboardingComplete,
    },
    {
      key: "add-first-product",
      title: "Add your first product",
      description: "Create a category and list your first product in your storefront.",
      href: "/dashboard/products/new",
      isComplete: signals.hasProduct,
    },
    {
      key: "upload-branding",
      title: "Upload logo & brand colors",
      description: "Customize your storefront's logo and brand colors.",
      href: "/dashboard/settings/branding",
      isComplete: signals.hasCustomizedTheme,
    },
  ];

  if (plan === "standard" || plan === "business") {
    steps.push({
      key: "add-field-officer",
      title: "Add your first field officer",
      description: "Invite a field officer to help manage farm visits and diagnoses.",
      href: "/dashboard/agents?add=1",
      isComplete: signals.hasFieldOfficer,
    });
  }

  if (plan === "business") {
    steps.push({
      key: "upload-rag-document",
      title: "Upload your first RAG document",
      description: "Upload a reference document to ground your AI assistant's answers.",
      href: "/dashboard/ai/documents",
      isComplete: signals.hasRagDocument,
    });
  }

  return steps;
}

export function isChecklistFullyComplete(steps: SetupStep[]): boolean {
  return steps.length > 0 && steps.every((s) => s.isComplete);
}
