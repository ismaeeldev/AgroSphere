import { z } from "zod";

// Module 6.4 (SRS 3.3.2) — shared create/edit validation, used by both
// app/api/dashboard/products/route.ts (POST) and app/api/dashboard/products/[id]/route.ts
// (PATCH), so the two routes can never silently drift out of sync on what counts as valid.

function countWords(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
}

export const productBaseSchema = z.object({
  name: z.string().trim().min(1, "Product name is required."),
  description: z
    .string()
    .trim()
    .refine((s) => countWords(s) >= 20, "Description must be at least 20 words."),
  categoryId: z.string().trim().min(1, "A category is required."),
  // max = Decimal(10, 2)'s ceiling — larger values would be a raw 500 "numeric field overflow".
  price: z.coerce.number().positive("Price must be a positive number.").max(99_999_999.99, "Price is too large."),
  currency: z.string().trim().min(1, "Currency is required."),
  images: z.array(z.string().trim().min(1)).min(1, "At least one image is required."),
  // max = Postgres int4 max (both columns are `Int`) — an over-large value would otherwise pass
  // validation and surface as a raw 500 "integer out of range" from the INSERT/UPDATE.
  stock: z.coerce.number().int("Stock must be a whole number.").min(0, "Stock cannot be negative.").max(2_147_483_647, "Stock is too large."),
  lowStockThreshold: z.coerce.number().int().min(0).max(2_147_483_647, "Low-stock threshold is too large.").nullable().optional(),
  sku: z
    .string()
    .trim()
    .min(1)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  roleTag: z.enum(["pest", "fungal", "growth", "weed", "unknown"]).nullable().optional(),
  regulatoryClass: z.enum(["general_use", "restricted_use"]),
  approvedLabelUrl: z
    .string()
    .trim()
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  requiresApplicatorCredential: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
});

export type ProductInput = z.infer<typeof productBaseSchema>;

/**
 * Cross-field gate, per SRS 3.3.2: `isActive` cannot be true when `regulatoryClass ===
 * "restricted_use"` and `approvedLabelUrl` is falsy. Enforced here so BOTH create and edit routes
 * call the exact same check — the UI's disabled toggle is a courtesy, this is the real gate.
 */
export function validateRegulatoryGate(input: Pick<ProductInput, "regulatoryClass" | "approvedLabelUrl" | "isActive">): string | null {
  if (input.regulatoryClass === "restricted_use" && input.isActive && !input.approvedLabelUrl) {
    return "A restricted-use product cannot be activated without an approved label document. Upload a label first.";
  }
  return null;
}
