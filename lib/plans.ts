// Single source of truth for plan tier summary data, per SRS 2.3.1's Plan Tiers table, character-
// for-character. Both the Home page's PricingTeaser (Module 4.2) and the full Pricing page
// (Module 4.4) import getPlanSummary() from here rather than hand-maintaining duplicate copies
// that could drift out of sync — SRS 1.4's own requirement that the pricing page "read from the
// same underlying plan/feature-gating data" applies equally to this teaser.
//
// This is a hardcoded-but-centralized source, not yet backed by a real admin-editable database
// table — Module 13 (SRS 2.5.1) is where Plan/feature-matrix config becomes a real DB entity.
export type PlanTier = "startup" | "standard" | "business";

export interface PlanSummary {
  tier: PlanTier;
  name: string;
  price: number;
  priceLabel: string;
  description: string;
  featured: boolean;
}

const PLAN_SUMMARIES: readonly PlanSummary[] = [
  {
    tier: "startup",
    name: "Startup",
    price: 25,
    priceLabel: "$25/mo",
    description: "A full storefront, order management, and the essentials to start selling.",
    featured: false,
  },
  {
    tier: "standard",
    name: "Standard",
    price: 50,
    priceLabel: "$50/mo",
    description: "Full finance tooling, discounts, and Field Officers for local trust.",
    featured: true,
  },
  {
    tier: "business",
    name: "Business",
    price: 100,
    priceLabel: "$100/mo",
    description: "AI chatbot, image diagnosis, and advanced analytics on top of Standard.",
    featured: false,
  },
];

export function getPlanSummary(): readonly PlanSummary[] {
  return PLAN_SUMMARIES;
}

// Full feature matrix, per SRS 2.3.1a's Feature Gating Matrix table, character-for-character.
// `introducedAt` marks the FIRST tier (reading Startup -> Standard -> Business) that includes
// this feature — a tier's card renders every feature where introducedAt is that tier or lower,
// distinguishing "new at this tier" (introducedAt === this tier) from "inherited" (introducedAt
// is a lower tier) per 4.4's UI Reference.
//
// Custom domain and Tenant-facing API/webhooks (SRS 2.3.1a's two fast-follow/post-MVP rows) are
// DELIBERATELY EXCLUDED from this list entirely, per SRS 1.4's instruction to omit them at MVP
// launch rather than show a grayed-out "coming soon" row. Add them here only once they actually
// ship, in the same release that ships them — never before.
const TIER_ORDER: PlanTier[] = ["startup", "standard", "business"];

export interface PlanFeature {
  key: string;
  label: string;
  introducedAt: PlanTier;
}

const PLAN_FEATURES: readonly PlanFeature[] = [
  { key: "storefront", label: "Storefront (Home, Products, Cart, Precision Dose, Case Studies)", introducedAt: "startup" },
  { key: "product-category-mgmt", label: "Product & Category Management", introducedAt: "startup" },
  { key: "order-mgmt", label: "Order Management", introducedAt: "startup" },
  { key: "finance-basic", label: "Finance & Revenue — basic view (read-only)", introducedAt: "startup" },
  { key: "bulk-ops", label: "Bulk CSV import/export, invoice PDF, low-stock alerts, wishlist, bulk reorder", introducedAt: "startup" },
  { key: "finance-full", label: "Finance & Revenue — refunds, disputes, payout reconciliation", introducedAt: "standard" },
  { key: "discounts", label: "Discounts & Coupons", introducedAt: "standard" },
  { key: "growth-utilities", label: "Abandoned cart recovery, back-in-stock alerts, product bundles, group pricing", introducedAt: "standard" },
  { key: "field-officers", label: "Field Officers / Nearby Help", introducedAt: "standard" },
  { key: "staff-audit-log", label: "Tenant-visible staff audit log", introducedAt: "standard" },
  { key: "ai-chatbot", label: "RAG AI Chatbot", introducedAt: "business" },
  { key: "image-diagnosis", label: "Image Disease Diagnosis", introducedAt: "business" },
  { key: "advanced-analytics", label: "Advanced analytics (cohort, LTV, funnel)", introducedAt: "business" },
];

const STAFF_SEATS: Record<PlanTier, string> = {
  startup: "Owner + 2",
  standard: "Owner + 5",
  business: "Unlimited",
};

const STORAGE: Record<PlanTier, string> = {
  startup: "2 GB",
  standard: "10 GB",
  business: "50 GB",
};

export interface PlanFeatureRow extends PlanFeature {
  isNew: boolean;
}

// Every feature this tier includes (itself + every lower tier's features), each flagged `isNew`
// if this is the tier that introduced it. Staff seats and storage are appended as their own rows
// since SRS 2.3.1a lists them in the same matrix despite not being a boolean feature flag.
export function getPlanFeatureRows(tier: PlanTier): readonly PlanFeatureRow[] {
  const tierIndex = TIER_ORDER.indexOf(tier);
  const rows = PLAN_FEATURES.filter((f) => TIER_ORDER.indexOf(f.introducedAt) <= tierIndex).map(
    (f) => ({ ...f, isNew: f.introducedAt === tier })
  );
  rows.push({ key: "staff-seats", label: `Staff seats: ${STAFF_SEATS[tier]}`, introducedAt: tier, isNew: false });
  rows.push({ key: "storage", label: `Storage: ${STORAGE[tier]}`, introducedAt: tier, isNew: false });
  return rows;
}

// Governs only this static, hardcoded data source's own staleness — bump this whenever the
// matrix/prices above change. A full admin-editable, database-backed, properly-versioned Feature
// Gating Matrix is Module 13's job (SRS 2.5.1); this constant exists only so the public pricing
// page can never silently drift from what this file currently says.
export const PLAN_DATA_VERSION = 1;

/** Keys of the boolean features the public pricing page lists (the numeric limits are separate rows). */
export const PLAN_FEATURE_KEYS: ReadonlySet<string> = new Set(PLAN_FEATURES.map((f) => f.key));
