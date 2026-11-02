import { productBaseSchema, validateRegulatoryGate, type ProductInput } from "@/lib/product-validation";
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

export function prepareRow(record: Record<TemplateColumn, string>, ctx: RowContext): PreparedRow {
  if (record.name.trim() === "") throw new RowFailure("missing_name", REASONS.missing_name());

  const categoryRaw = record.category.trim();
  if (categoryRaw === "") throw new RowFailure("missing_category", REASONS.missing_category());
  const categoryId = ctx.categoryIds.has(categoryRaw) ? categoryRaw : ctx.categoryByName.get(collapse(categoryRaw));
  if (!categoryId) throw new RowFailure("unknown_category", REASONS.unknown_category(categoryRaw));

  const priceRaw = record.price.trim();
  if (!/^\d+(\.\d+)?$/.test(priceRaw)) throw new RowFailure("invalid_price", REASONS.invalid_price(priceRaw));
  const stockRaw = record.stock.trim();
  if (!/^\d+$/.test(stockRaw)) throw new RowFailure("invalid_stock", REASONS.invalid_stock(stockRaw));

  let currency = ctx.defaultCurrency;
  if (record.currency.trim() !== "") {
    if (!/^[A-Za-z]{3}$/.test(record.currency.trim())) throw new RowFailure("invalid_currency", REASONS.invalid_currency());
    currency = record.currency.trim().toUpperCase();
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
    price: priceRaw,
    currency,
    images: imageUrls,
    stock: stockRaw,
    sku: record.sku.trim() === "" ? null : record.sku.trim(),
    roleTag: roleRaw === "" ? null : roleRaw,
    regulatoryClass: classRaw === "" ? "general_use" : classRaw,
    approvedLabelUrl: labelUrl,
    requiresApplicatorCredential,
    isActive,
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
  return parsed.data;
}
