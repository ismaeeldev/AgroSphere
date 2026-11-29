import type { PlanTier } from "@prisma/client";
import { isLockActive } from "./period";

// Module 13.1 - what a tenant is charged. Money is integer MINOR units (cents) everywhere in this module.
export interface PriceInputs {
  plan: PlanTier;
  priceLockedAt: Date | null;
  lockedPriceMinor: number | null;
  /** Negotiated monthly price in major units (Tenant.customPriceOverride), or null. */
  customPriceOverrideMajor: number | null;
}

export function toMinor(major: number | string | { toString(): string }): number {
  const n = Number(major.toString());
  return Math.round(n * 100);
}

export interface EffectivePrice {
  amountMinor: number;
  source: "custom_override" | "grandfathered" | "list";
  lockExpired: boolean;
}

/**
 * custom override wins (sales deal); else the locked price while the 12-month window is open; else the CURRENT list price.
 * `listMinor` is the plan's current list price in minor units.
 */
export function effectivePrice(t: PriceInputs, listMinor: number, now: Date): EffectivePrice {
  if (t.customPriceOverrideMajor !== null) return { amountMinor: toMinor(t.customPriceOverrideMajor), source: "custom_override", lockExpired: false };
  const active = isLockActive(t.priceLockedAt, now);
  // SD-121: grandfathering protects against increases only; after a list-price cut the tenant pays the lower price.
  if (active && t.lockedPriceMinor !== null) return { amountMinor: Math.min(t.lockedPriceMinor, listMinor), source: "grandfathered", lockExpired: false };
  return { amountMinor: listMinor, source: "list", lockExpired: t.priceLockedAt !== null && !active };
}

/** Plan-change rule (decision, SRS is silent): upgrades bill the prorated difference now; downgrades take effect at period end. */
export function planChangeRule(from: PlanTier, to: PlanTier): { timing: "immediate" | "period_end" | "none"; proration: "create_prorations" | "none" } {
  const rank = { startup: 0, standard: 1, business: 2 } as const;
  if (from === to) return { timing: "none", proration: "none" };
  return rank[to] > rank[from] ? { timing: "immediate", proration: "create_prorations" } : { timing: "period_end", proration: "none" };
}
