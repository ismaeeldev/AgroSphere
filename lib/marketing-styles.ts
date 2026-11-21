// Shared Standard-tier visual-emphasis treatment, used by BOTH the Pricing page's full 3-card
// grid (Module 4.4) and the Home page's PricingTeaser (Module 4.2) — a single source so the two
// pages' "Most Popular" treatment can never drift apart, per SRS 0.3e's reuse discipline.
//
// The badge uses the SAME --brand-action (#2E7D32) contrast-override Module 4.1 establishes for every Marketing
// Site CTA, NOT `bg-secondary` — the base `secondary` token only achieves 2.78:1 contrast with
// white text, which fails WCAG AA and doesn't qualify for the 3:1 large-text exception at this
// badge's `text-xs` size.
export const TIER_EMPHASIS_CARD_CLASSES = "border-2 border-secondary shadow-2xl";
export const TIER_EMPHASIS_SCALE_CLASSES = "md:scale-105";
export const TIER_EMPHASIS_BADGE_CLASSES =
  "absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-brand-action px-3 py-1 text-xs font-semibold text-white";
