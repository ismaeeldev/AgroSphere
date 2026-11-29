import { currencyExponent } from "@/lib/checkout/take-rate";
import { z } from "zod";
import { isTenantImageUrl } from "@/lib/case-studies/shared";

// Module 6.4 (SRS 3.3.2) — shared create/edit validation, used by both
// app/api/dashboard/products/route.ts (POST) and app/api/dashboard/products/[id]/route.ts
// (PATCH), so the two routes can never silently drift out of sync on what counts as valid.

function countWords(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
}

// https-only URL (rejects javascript:, data:, http:). Upload routes return Cloudinary secure_url (https).
const httpsUrl = z
  .string()
  .trim()
  .max(2048, "URL is too long.")
  .refine((v) => {
    try {
      return new URL(v).protocol === "https:";
    } catch {
      return false;
    }
  }, "URLs must be valid https links.");

// D-007: the default catalog (approve route, demo seed) stores app-bundled root-relative images ("/images/products/x.png"). Those rows must stay
// editable (price, unpublish...) without re-uploading; foreignAssetError still refuses any NEW non-tenant value, so this only admits what is already stored.
const bundledImagePath = z
  .string()
  .trim()
  .max(300)
  .regex(/^\/images\/[A-Za-z0-9._/-]+$/, "URLs must be valid https links.")
  .refine((v) => !v.includes(".."), "URLs must be valid https links.");

function digitStringToNumber(v: unknown): unknown {
  return typeof v === "string" ? (/^\s*\d+\s*$/.test(v) ? Number(v.trim()) : Number.NaN) : v;
}

export const productBaseSchema = z.object({
  name: z.string().trim().min(1, "Product name is required.").max(200, "Product name is too long (max 200 characters)."),
  description: z
    .string()
    .trim()
    .max(10000, "Description is too long (max 10000 characters).")
    .refine((s) => countWords(s) >= 20, "Description must be at least 20 words."),
  categoryId: z.string().trim().min(1, "A category is required."),
  // max = Decimal(10, 2)'s ceiling — larger values would be a raw 500 "numeric field overflow".
  price: z.preprocess(
    // Plain decimal strings only ("1e3", "0x10", "" are rejected as NaN).
    (v) => (typeof v === "string" ? (/^\d+(\.\d+)?$/.test(v.trim()) ? Number(v.trim()) : Number.NaN) : v),
    z
      .number("Price must be a valid number.")
      .positive("Price must be a positive number.")
      .max(99_999_999.99, "Price is too large.")
      // Money has at most 2 decimals; anything else used to be silently rounded by the database (10.999 -> 11.00).
      .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Price can have at most 2 decimal places.")
  ),
  currency: z.string().trim().regex(/^[A-Z]{3}$/, "Currency must be a 3-letter uppercase code (e.g. USD)."),
  images: z.array(httpsUrl.or(bundledImagePath)).min(1, "At least one image is required.").max(12, "A product can have at most 12 images."),
  // max = Postgres int4 max (both columns are `Int`) — an over-large value would otherwise pass
  // validation and surface as a raw 500 "integer out of range" from the INSERT/UPDATE.
  // Audit C-004: z.coerce.number() silently turned null / "" / true / [] into 0 or 1. Only real numbers and plain digit strings (the CSV import
  // passes digit strings) are accepted; everything else is a validation error.
  stock: z.preprocess(digitStringToNumber, z.number("Stock must be a whole number.").int("Stock must be a whole number.").min(0, "Stock cannot be negative.").max(2_147_483_647, "Stock is too large.")),
  lowStockThreshold: z.preprocess(digitStringToNumber, z.number("Low-stock threshold must be a whole number.").int("Low-stock threshold must be a whole number.").min(0).max(2_147_483_647, "Low-stock threshold is too large.")).nullable().optional(),
  sku: z
    .string()
    .trim()
    .min(1)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  roleTag: z.enum(["pest", "fungal", "growth", "weed", "unknown"]).nullable().optional(),
  regulatoryClass: z.enum(["general_use", "restricted_use"]),
  approvedLabelUrl: httpsUrl
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  requiresApplicatorCredential: z.boolean().optional().default(false),
  stockExpiryDate: z
    .string()
    .regex(/^d{4}-d{2}-d{2}$/, "Use the format YYYY-MM-DD.")
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  activeIngredient: z
    .string()
    .trim()
    .max(120)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  formulation: z
    .string()
    .trim()
    .max(60)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  registrationNumber: z
    .string()
    .trim()
    .max(80)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  registrationCountry: z
    .string()
    .trim()
    .max(60)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  costPrice: z.preprocess((v) => (v === "" || v === undefined ? null : typeof v === "string" ? (/^\d+(\.\d{1,2})?$/.test(v.trim()) ? Number(v.trim()) : Number.NaN) : v), z.number("Cost must be a valid number.").min(0, "Cost cannot be negative.").max(99_999_999.99).nullable()).optional(),
  taxCode: z.string().trim().regex(/^txcd_[0-9]{8}$/, "A Stripe tax code looks like txcd_99999999.").nullable().optional().or(z.literal("")).transform((v) => (v ? v : null)),
  minQtyPerOrder: z.number().int().min(1).max(999).nullable().optional().transform((v) => v ?? null),
  qtyStep: z.number().int().min(1).max(999).nullable().optional().transform((v) => v ?? null),
  packLabel: z.string().trim().max(60).nullable().optional().transform((v) => (v ? v : null)),
  // F-1013: numeric pack size + unit (both or neither).
  packSize: z.preprocess((v) => (v === "" || v === undefined || v === null ? null : typeof v === "string" ? Number(v.trim()) : v), z.number("Pack size must be a number.").positive("Pack size must be above zero.").max(999_999).nullable()).optional().transform((v) => v ?? null),
  packUnit: z.enum(["ml", "l", "g", "kg"], "Choose ml, l, g or kg.").nullable().optional().or(z.literal("")).transform((v) => (v ? v : null)),
  dangerousGoods: z.boolean().optional().default(false),
  // F-1007/F-1314: crops named on the label (max 20, each up to 40 characters, duplicates removed case-insensitively).
  targetCrops: z.array(z.string().trim().min(1).max(40)).max(20, "List at most 20 crops.").optional().transform((v) => { const seen = new Set<string>(); return (v ?? []).filter((c) => { const k = c.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }); }),
  maxQtyPerOrder: z.number().int().min(1).max(999).nullable().optional().transform((v) => v ?? null),
  maxQtyPer30Days: z.number().int().min(1).max(99999).nullable().optional().transform((v) => v ?? null), // F-1008
  lotNumber: z
    .string()
    .trim()
    .max(60)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  isActive: z.boolean().optional().default(true),
});

/**
 * Audit C-010: PATCH-side schema. Seeded/default-catalog products have descriptions under 20 words, and the edit route needs the full body, so
 * the 20-word rule blocked even a price change or unpublish. On edit the rule applies only when the description is being CHANGED (see
 * descriptionRuleError); create and CSV import keep the strict productBaseSchema.
 */
export const productPatchSchema = productBaseSchema.extend({
  description: z.string().trim().min(1, "Description is required.").max(10000, "Description is too long (max 10000 characters)."),
});

/** Edit-only 20-word rule: null when ok, i.e. the text is long enough OR identical to what is already stored. */
export function descriptionRuleError(next: string, stored: string | null | undefined): string | null {
  if (countWords(next) >= 20) return null;
  if (stored != null && next.trim() === stored.trim()) return null;
  return "Description must be at least 20 words.";
}

export type ProductInput = z.infer<typeof productBaseSchema>;

/**
 * Standard 400 body for a failed productBaseSchema parse. SRS 5.23 / 5.22a.2: a validation failure must say WHICH field(s) to fix, all at
 * once, not just the first message. `fields` is the SRS 5.23 shape ({field: message}); `fieldErrors` is the project-wide shape lib/form-errors.ts reads.
 */
export function productValidationBody(error: z.ZodError) {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".") || "_form";
    fields[key] ??= issue.message;
  }
  return {
    error: "validation_error",
    message: error.issues[0]?.message ?? "Invalid product data.",
    retryable: false,
    fields,
    fieldErrors: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, [v]])),
  };
}

/**
 * F-2101: Stripe charges zero-decimal currencies (UGX, JPY, ...) in whole units, so a fractional list price would be shown with decimals but charged rounded.
 * Returns the message to show under the price field, or null.
 */
// F-1416: one currency per store. An edit must never silently re-label a stored price (the old code wrote the
// store currency over the stored one, so the same number changed value). A stored product whose currency
// differs from the store's is refused until it is re-priced by hand, instead of being rewritten.
export function storedCurrencyMismatchError(stored: string | null | undefined, storeCurrency: string | null | undefined): string | null {
  if (!stored || !storeCurrency) return null;
  if (stored.trim().toUpperCase() === storeCurrency.trim().toUpperCase()) return null;
  return `This product is priced in ${stored.trim().toUpperCase()}, but this store sells in ${storeCurrency.trim().toUpperCase()}. The change was not saved: re-enter the price in ${storeCurrency.trim().toUpperCase()} or ask support to review the store currency.`;
}

export function priceCurrencyError(input: Pick<ProductInput, "price" | "currency">): string | null {
  if (currencyExponent(input.currency) === 0 && !Number.isInteger(Number(input.price))) return `Prices in ${input.currency} are whole numbers (this currency has no decimals).`;
  return null;
}

/**
 * F-2102: the same whole-number rule for any other money amount a store types (volume tier price, bundle price,
 * fixed-amount discount). `what` names the field in the message.
 */
export function wholeAmountCurrencyError(amount: number, currency: string, what: string): string | null {
  if (currencyExponent(currency) === 0 && !Number.isInteger(Number(amount))) return `${what} in ${currency} must be a whole number (this currency has no decimals).`;
  return null;
}

/**
 * F-1730: a NEW restricted-use product needs its registration number (and country), so a buyer and a regulator can check it. Only enforced when a product is
 * created or imported: existing restricted-use products keep saving without it (they are shown without the number until the owner adds it).
 */
export function registrationRequiredError(input: Pick<ProductInput, "regulatoryClass" | "registrationNumber" | "registrationCountry">): string | null {
  if (input.regulatoryClass === "restricted_use" && (!input.registrationNumber || !input.registrationCountry)) {
    return "A restricted-use product needs its registration number and the country it is registered in.";
  }
  return null;
}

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

/**
 * Audit C-002: product images and the label document must be assets THIS tenant uploaded (the upload routes and the CSV import engine always
 * produce a Cloudinary URL under agrosphere/{tenantId}/). Any other https URL would be blocked by the storefront CSP (broken image), could be a
 * tracking pixel, or could point at another tenant's asset (which that tenant's purge/cleanup would later destroy). `allowed` lists URLs already
 * stored on the row, so an edit never fails on a legacy value it did not change. Returns an error message or null.
 */
export function foreignAssetError(tenantId: string, urls: readonly (string | null | undefined)[], allowed: readonly (string | null | undefined)[] = []): string | null {
  const ok = new Set(allowed.filter(Boolean) as string[]);
  for (const u of urls) {
    if (!u || ok.has(u)) continue;
    if (!isTenantImageUrl(u, tenantId)) return "Images and label documents must be uploaded through the product form.";
  }
  return null;
}
