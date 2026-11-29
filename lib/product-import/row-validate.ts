import { productBaseSchema, validateRegulatoryGate, registrationRequiredError, priceCurrencyError, type ProductInput } from "@/lib/product-validation";
import { IMPORT_LIMITS, type TemplateColumn } from "./constants";
import { REASONS, RowFailure, type FailureCode } from "./failures";

// Module 12.1 - turns one CSV record into a validated ProductInput. The accept/reject decision is made
// by the SAME productBaseSchema + validateRegulatoryGate the single-product create route uses (Module
// 6.4); the code below only (a) converts CSV text to the typed values the form would have sent and
// (b) maps the schema's issues onto the stable failure vocabulary. There is no looser bulk path.
// CSV-only additions, all STRICTER than the form and documented: blank stock/price are rejected
// (zod would coerce "" to 0), numbers must be plain decimals, currency must be a 3-letter code, and a
// restricted-use row needs a label document even when it is imported inactive (SRS 3.14.1).

export interface RowContext {
  /** lower-cased, whitespace-collapsed category name -> id */
  categoryByName: ReadonlyMap<string, string>;
  categoryIds: ReadonlySet<string>;
  defaultCurrency: string;
}

export interface PreparedRow {
  draft: ProductInput;
  imageUrls: string[];
  labelUrl: string | null;
}

const MAX_NAME_CHARS = 200;
const MAX_SKU_CHARS = 64;
const ROLE_TAGS = ["pest", "fungal", "growth", "weed", "unknown"] as const;
const collapse = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

function parseBool(col: string, raw: string, fallback: boolean): boolean {
  const v = raw.trim().toLowerCase();
  if (v === "") return fallback;
  if (["true", "yes", "y", "1"].includes(v)) return true;
  if (["false", "no", "n", "0"].includes(v)) return false;
  throw new RowFailure("invalid_boolean", REASONS.invalid_boolean(col, raw));
}

export function countWords(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
}

export function splitImageUrls(raw: string): string[] {
  return raw
    .split("|")
    .map((u) => u.trim())
    .filter(Boolean);
}

const ISSUE_CODES: Record<string, FailureCode> = {
  name: "missing_name",
  description: "invalid_description",
  categoryId: "missing_category",
  price: "invalid_price",
  currency: "invalid_currency",
  images: "missing_image",
  stock: "invalid_stock",
  sku: "invalid_sku",
  roleTag: "invalid_role_tag",
  regulatoryClass: "invalid_regulatory_class",
  approvedLabelUrl: "missing_label",
};

/**
 * F-2112: turn a spreadsheet price into plain "digits[.digits]". Thousands separators (comma, space, or dot in European style) are dropped only when
 * they sit in 3-digit groups; a lone comma followed by 1-2 digits is a decimal comma. Anything else is returned unchanged and fails the strict check.
 */
export function normalizeCsvPrice(raw: string): string {
  const s = raw.replace(/ /g, " ").trim();
  if (/^\d{1,3}([ ]\d{3})+(\.\d+)?$/.test(s)) return s.replace(/ /g, "");
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return s.replace(/,/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) return s.replace(/\./g, "").replace(",", ".");
  if (/^\d+,\d{1,2}$/.test(s)) return s.replace(",", ".");
  return s;
}

export function prepareRow(record: Record<TemplateColumn, string>, ctx: RowContext): PreparedRow {
  if (record.name.trim() === "") throw new RowFailure("missing_name", REASONS.missing_name());

  // CSV-only length caps (the form has none): a 20,000-character cell must not become a 20,000-character product name / SKU.
  if (record.name.trim().length > MAX_NAME_CHARS) throw new RowFailure("invalid_row", REASONS.invalid_row(`Name too long: ${record.name.trim().length} characters, the limit is ${MAX_NAME_CHARS}.`));
  if (record.sku.trim().length > MAX_SKU_CHARS) throw new RowFailure("invalid_sku", `Invalid SKU: ${record.sku.trim().length} characters, the limit is ${MAX_SKU_CHARS}.`);

  const categoryRaw = record.category.trim();
  if (categoryRaw === "") throw new RowFailure("missing_category", REASONS.missing_category());
  const categoryId = ctx.categoryIds.has(categoryRaw) ? categoryRaw : ctx.categoryByName.get(collapse(categoryRaw));
  if (!categoryId) throw new RowFailure("unknown_category", REASONS.unknown_category(categoryRaw));

  const priceRaw = record.price.trim();
  // F-2112: spreadsheet exports in common locales ("1,250.00", "1 500", "1.250,00", "12,50") are normalised before the strict check.
  const priceNormalised = normalizeCsvPrice(priceRaw);
  if (!/^\d+(\.\d+)?$/.test(priceNormalised)) throw new RowFailure("invalid_price", REASONS.invalid_price(priceRaw));
  const stockRaw = record.stock.trim();
  if (!/^\d+$/.test(stockRaw)) throw new RowFailure("invalid_stock", REASONS.invalid_stock(stockRaw));

  let currency = ctx.defaultCurrency;
  if (record.currency.trim() !== "") {
    if (!/^[A-Za-z]{3}$/.test(record.currency.trim())) throw new RowFailure("invalid_currency", REASONS.invalid_currency());
    // F-2111: a differing CSV currency fails the row instead of being silently relabelled (12.00 USD must not become 12.00 PKR).
    if (record.currency.trim().toUpperCase() !== ctx.defaultCurrency.toUpperCase()) {
      throw new RowFailure("invalid_currency", `Currency ${record.currency.trim().toUpperCase()} does not match this store's currency (${ctx.defaultCurrency}). Convert the price or clear the currency column.`);
    }
    currency = ctx.defaultCurrency;
  }

  const roleRaw = record.roleTag.trim().toLowerCase();
  if (roleRaw !== "" && !(ROLE_TAGS as readonly string[]).includes(roleRaw)) {
    throw new RowFailure("invalid_role_tag", REASONS.invalid_role_tag(record.roleTag.trim()));
  }

  const classRaw = record.regulatoryClass.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (classRaw !== "" && classRaw !== "general_use" && classRaw !== "restricted_use") {
    throw new RowFailure("invalid_regulatory_class", REASONS.invalid_regulatory_class(record.regulatoryClass.trim()));
  }
  const isActive = parseBool("isActive", record.isActive, true);
  const requiresApplicatorCredential = parseBool("requiresApplicatorCredential", record.requiresApplicatorCredential, false);

  const imageUrls = splitImageUrls(record.imageUrls);
  if (imageUrls.length > IMPORT_LIMITS.maxImagesPerRow) {
    throw new RowFailure("too_many_images", REASONS.too_many_images(imageUrls.length, IMPORT_LIMITS.maxImagesPerRow));
  }
  const labelUrl = record.labelDocumentUrl.trim() === "" ? null : record.labelDocumentUrl.trim();

  // The decisive gate: the shared schema. URLs stand in for the final Cloudinary URLs here, so the
  // same "min 1 image" / "label" rules apply; the real URLs are re-validated again before the insert.
  const parsed = productBaseSchema.safeParse({
    name: record.name,
    description: record.description,
    categoryId,
    price: priceNormalised,
    currency,
    images: imageUrls,
    stock: stockRaw,
    sku: record.sku.trim() === "" ? null : record.sku.trim(),
    roleTag: roleRaw === "" ? null : roleRaw,
    regulatoryClass: classRaw === "" ? "general_use" : classRaw,
    approvedLabelUrl: labelUrl,
    requiresApplicatorCredential,
    isActive,
    registrationNumber: record.registrationNumber?.trim() || null,
    registrationCountry: record.registrationCountry?.trim() || null,
    activeIngredient: record.activeIngredient?.trim() || null,
    formulation: record.formulation?.trim() || null,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const key = String(issue.path[0] ?? "");
    const code = ISSUE_CODES[key] ?? "invalid_row";
    let reason: string = issue.message;
    if (code === "invalid_description") reason = REASONS.invalid_description(countWords(record.description));
    else if (code === "missing_image") reason = REASONS.missing_image();
    else if (code === "invalid_price") reason = `Invalid price: ${issue.message}`;
    else if (code === "invalid_stock") reason = `Invalid stock: ${issue.message}`;
    else if (code === "missing_name") reason = REASONS.missing_name();
    throw new RowFailure(code, reason);
  }
  const draft = parsed.data;

  const priceErr = priceCurrencyError(draft);
  if (priceErr) throw new RowFailure("invalid_price", priceErr);
  const gate = validateRegulatoryGate(draft);
  if (gate) throw new RowFailure("missing_label", REASONS.missing_label());
  if (draft.regulatoryClass === "restricted_use" && !draft.approvedLabelUrl) {
    throw new RowFailure("missing_label", REASONS.missing_label());
  }
  return { draft, imageUrls, labelUrl: draft.approvedLabelUrl };
}

/** Re-validates the product with the final Cloudinary URLs through the same schema + regulatory gate. */
export function finalizeInput(prepared: PreparedRow, imageCloudUrls: string[], labelCloudUrl: string | null): ProductInput {
  const parsed = productBaseSchema.safeParse({ ...prepared.draft, images: imageCloudUrls, approvedLabelUrl: labelCloudUrl });
  if (!parsed.success) throw new RowFailure("invalid_row", parsed.error.issues[0]?.message ?? "Invalid product data.");
  const gate = validateRegulatoryGate(parsed.data);
  if (gate) throw new RowFailure("missing_label", REASONS.missing_label());
  if (parsed.data.regulatoryClass === "restricted_use" && !parsed.data.approvedLabelUrl) throw new RowFailure("missing_label", REASONS.missing_label());
  const regErr = registrationRequiredError(parsed.data);
  if (regErr) throw new RowFailure("invalid_row", regErr);
  return parsed.data;
}
