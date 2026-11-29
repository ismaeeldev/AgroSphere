// Module 12.1 - stable failure-reason vocabulary. `code` is persisted and never renamed; the friendly
// sentence is what a non-technical distributor reads in the results table and the rejected-rows CSV.

export type FetchTarget = "image" | "label";

export const FETCH_KINDS = [
  "bad_url", // not a parseable http(s) URL
  "blocked", // resolves to a private/internal address (SSRF guard) or a disallowed scheme/port
  "dns", // host did not resolve
  "redirects", // too many redirects
  "http", // non-2xx answer
  "too_large", // exceeds the byte cap
  "timeout",
  "wrong_type", // magic bytes are not an allowed type
  "network", // connection reset, TLS error, etc.
] as const;
export type FetchKind = (typeof FETCH_KINDS)[number];

export type FailureCode =
  | "missing_name"
  | "invalid_description"
  | "missing_category"
  | "unknown_category"
  | "invalid_price"
  | "invalid_stock"
  | "invalid_currency"
  | "invalid_role_tag"
  | "invalid_regulatory_class"
  | "invalid_boolean"
  | "invalid_sku"
  | "missing_image"
  | "too_many_images"
  | "missing_label"
  | "duplicate_sku"
  | "duplicate_name"
  | "quota_exceeded"
  | "upload_failed"
  | "invalid_row"
  | "internal_error"
  | `${FetchTarget}_${FetchKind}`;

export class RowFailure extends Error {
  constructor(
    readonly code: FailureCode,
    readonly reason: string,
  ) {
    super(reason);
    this.name = "RowFailure";
  }
}

const FETCH_REASON: Record<FetchKind, (what: string, detail?: string) => string> = {
  bad_url: (w, d) => `${w} link is not a valid web address${d ? `: "${d}"` : ""}. Use a full http:// or https:// link.`,
  blocked: (w) => `${w} link points to a private or internal address, which is not allowed. Use a public link.`,
  dns: (w) => `${w} link's website address could not be found. Check the spelling of the link.`,
  redirects: (w) => `${w} link redirects too many times. Use the direct link to the file.`,
  http: (w, d) => `${w} link could not be downloaded${d ? ` (the site answered ${d})` : ""}. Make sure the link is public.`,
  too_large: (w, d) => `${w} file is too large${d ? ` (limit ${d})` : ""}. Use a smaller file.`,
  timeout: (w) => `${w} link took too long to download. Try again, or use a faster host.`,
  wrong_type: (w, d) => `${w} link is not ${d ?? "a supported file"}. Use a JPEG, PNG, WebP or GIF picture${w === "Label" ? " (or a PDF)" : ""}.`,
  network: (w) => `${w} link could not be reached. Check that the site is online and public.`,
};

export function fetchFailure(target: FetchTarget, kind: FetchKind, detail?: string): RowFailure {
  const what = target === "image" ? "Image" : "Label";
  return new RowFailure(`${target}_${kind}` as FailureCode, FETCH_REASON[kind](what, detail));
}

export const REASONS = {
  missing_name: () => "Missing name: the name column was empty.",
  invalid_description: (words: number) =>
    `Description too short: it has ${words} word${words === 1 ? "" : "s"}, at least 20 are required.`,
  missing_category: () => "Missing category: the category column was empty.",
  unknown_category: (v: string) => `Unknown category: "${v}" does not match any of your categories. Create it first or fix the spelling.`,
  invalid_price: (v: string) => `Invalid price: "${v}" is not a positive number (example: 12.50).`,
  invalid_stock: (v: string) => `Invalid stock: "${v}" is not a whole number of 0 or more.`,
  invalid_currency: () => "Invalid currency: use a 3-letter code such as USD.",
  invalid_role_tag: (v: string) => `Invalid role tag: "${v}". Use one of pest, fungal, growth, weed or unknown (or leave empty).`,
  invalid_regulatory_class: (v: string) => `Invalid regulatory class: "${v}". Use general_use or restricted_use.`,
  invalid_boolean: (col: string, v: string) => `Invalid value "${v}" in ${col}. Use true or false.`,
  invalid_sku: () => "Invalid SKU.",
  missing_image: () => "Missing image: imageUrls column was empty. Every product needs at least one image link.",
  too_many_images: (n: number, max: number) => `Too many images: ${n} links given, the limit is ${max} per product.`,
  missing_label: () => "Restricted-use product missing labelDocumentUrl: restricted-use products need an approved label document link.",
  duplicate_sku: (sku: string) => `Duplicate SKU: '${sku}' already exists for this tenant.`,
  // F-2177: a row without a SKU cannot be matched on re-import, so an identical name in the same category is refused instead of creating a twin.
  duplicate_name: (name: string) => `A product named '${name}' already exists in this category. Add a SKU to this row to update that product instead.`,
  quota_exceeded: () => "Storage limit reached: your plan's storage is full. Remove unused images or upgrade your plan, then re-upload this row.",
  upload_failed: () => "Upload failed: the file could not be stored right now. Re-upload this row later.",
  invalid_row: (msg: string) => msg,
  internal_error: () => "Something went wrong while importing this row. Re-upload it to try again.",
} as const;

/** Codes whose rows are worth re-uploading as-is later (transient), shown as a hint only. */
export const RETRYABLE_CODES: ReadonlySet<string> = new Set(["upload_failed", "internal_error", "image_timeout", "image_network", "label_timeout", "label_network"]);
