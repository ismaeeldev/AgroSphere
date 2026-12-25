import type { PlanTier } from "@prisma/client";

// Module 13.1 - the static DEFINITION of the matrix rows (keys/labels/kind). Values live in the FeatureFlag table.
export const TIERS: readonly PlanTier[] = ["startup", "standard", "business"];

export interface MatrixRowDef {
  key: string;
  label: string;
  kind: "module" | "limit";
  /** Core rows may never be disabled on any tier (lock-out safeguard). */
  core?: boolean;
  unit?: string;
}

export const MATRIX_ROWS: readonly MatrixRowDef[] = [
  { key: "storefront", label: "Storefront (Home, Products, Cart, Precision Dose, Case Studies)", kind: "module", core: true },
  { key: "product-category-mgmt", label: "Product & Category Management", kind: "module", core: true },
  { key: "order-mgmt", label: "Order Management", kind: "module", core: true },
  { key: "finance-basic", label: "Finance & Revenue - basic view", kind: "module", core: true },
  { key: "finance-full", label: "Finance & Revenue - refunds, disputes, payout reconciliation", kind: "module" },
  { key: "bulk-ops", label: "Bulk CSV import/export, invoice PDF, low-stock alerts, wishlist, bulk reorder", kind: "module" },
  { key: "discounts", label: "Discounts & Coupons", kind: "module" },
  { key: "growth-utilities", label: "Abandoned cart recovery, back-in-stock, bundles, group pricing", kind: "module" },
  { key: "field-officers", label: "Field Officers / Nearby Help", kind: "module" },
  { key: "staff-audit-log", label: "Tenant-visible staff audit log", kind: "module" },
  { key: "ai-chatbot", label: "RAG AI Chatbot", kind: "module" },
  { key: "image-diagnosis", label: "Image Disease Diagnosis", kind: "module" },
  { key: "advanced-analytics", label: "Advanced analytics (cohort, LTV, funnel)", kind: "module" },
  { key: "custom-domain", label: "Custom domain (fast-follow)", kind: "module" },
  { key: "tenant-api", label: "Tenant-facing API/webhooks (post-MVP)", kind: "module" },
  { key: "staff-seats", label: "Staff seats (including the owner; blank = unlimited)", kind: "limit", unit: "seats" },
  { key: "storage-gb", label: "Storage (blank = unlimited)", kind: "limit", unit: "GB" },
  { key: "custom-pages", label: "Custom storefront pages (blank = unlimited)", kind: "limit", unit: "pages" },
  { key: "ai-chat-messages", label: "AI chat messages per billing month (blank = no cap)", kind: "limit", unit: "messages" },
  { key: "ai-diagnoses", label: "Diagnosis requests per billing month (blank = no cap)", kind: "limit", unit: "requests" },
];

export const MATRIX_KEYS = new Set(MATRIX_ROWS.map((r) => r.key));
export const rowDef = (key: string) => MATRIX_ROWS.find((r) => r.key === key);

export interface CellEdit {
  tier: PlanTier;
  featureKey: string;
  enabled: boolean;
  numericLimit: number | null;
}

export type MatrixValidation = { ok: true } | { ok: false; errors: string[] };

/** Server-side lock-out safeguard + shape validation of a set of edited cells. */
export function validateMatrixEdits(edits: readonly CellEdit[]): MatrixValidation {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const e of edits) {
    const def = rowDef(e.featureKey);
    const id = `${e.tier}:${e.featureKey}`;
    if (!TIERS.includes(e.tier)) {
      errors.push(`Unknown tier ${String(e.tier)}.`);
      continue;
    }
    if (!def) {
      errors.push(`Unknown feature ${e.featureKey}.`);
      continue;
    }
    if (seen.has(id)) {
      errors.push(`Duplicate cell ${id}.`);
      continue;
    }
    seen.add(id);
    if (def.kind === "module") {
      if (e.numericLimit !== null) errors.push(`${def.label}: module rows carry no numeric limit.`);
      if (def.core && !e.enabled) errors.push(`${def.label} is a core feature and cannot be disabled on any plan.`);
    } else {
      if (e.numericLimit !== null && (!Number.isInteger(e.numericLimit) || e.numericLimit < 0 || e.numericLimit > 1_000_000)) {
        errors.push(`${def.label}: limit must be a whole number between 0 and 1,000,000, or blank.`);
      }
      if ((e.featureKey === "staff-seats" || e.featureKey === "storage-gb") && (!e.enabled || e.numericLimit === 0)) {
        errors.push(`${def.label} cannot be disabled or set to 0 (that would lock the plan out of core features).`);
      }
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true };
}
