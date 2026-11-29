// Module 12.1 (SRS 3.14.1) - bulk product CSV import/export: every limit and the CSV column contract
// in one place. All limits are enforced SERVER-SIDE (the client only mirrors them for friendly hints).

export const IMPORT_LIMITS = {
  /** Hard cap on the uploaded CSV, enforced while the body streams in (never buffered past this). */
  maxFileBytes: 5 * 1024 * 1024,
  maxRows: 2000,
  maxColumns: 64,
  /** One CSV cell (a very long description is the largest legitimate cell). */
  maxCellChars: 20_000,
  maxImagesPerRow: 8,
  /** Per image URL download. */
  maxImageBytes: 5 * 1024 * 1024,
  /** Label PDF/image download. */
  maxLabelBytes: 10 * 1024 * 1024,
  fetchTimeoutMs: 15_000,
  maxRedirects: 3,
  /** Rows processed per persisted batch (a crash loses at most one batch of progress). */
  batchSize: 10,
  /** Rows processed in parallel inside one batch. */
  rowConcurrency: 3,
  /** Image downloads in parallel inside one row. */
  imageConcurrency: 2,
  /** Imports a tenant may start per hour. */
  importsPerHour: 10,
  /** Upload stage: hard wall for the whole preview parse. */
  maxUrlChars: 2048,
  /** A job with no heartbeat for this long is re-queued; for STALLED_FAIL_MINUTES it is failed. */
  stuckAfterMinutes: 15,
  stalledFailMinutes: 120,
  /** An uploaded-but-never-started job is discarded after this. */
  abandonedUploadHours: 24,
} as const;

/** Template / export column order. `labelDocumentUrl` replaces the Prisma field name approvedLabelUrl. */
export const TEMPLATE_COLUMNS = [
  "name",
  "description",
  "price",
  "currency",
  "category",
  "stock",
  "sku",
  "roleTag",
  "isActive",
  "regulatoryClass",
  "labelDocumentUrl",
  "requiresApplicatorCredential",
  "imageUrls",
  "registrationNumber",
  "registrationCountry",
  "activeIngredient",
  "formulation",
] as const;

export type TemplateColumn = (typeof TEMPLATE_COLUMNS)[number];

export const REQUIRED_COLUMNS: readonly TemplateColumn[] = ["name", "price", "category"];

/** Human labels for the mapping UI. */
export const COLUMN_LABELS: Record<TemplateColumn, string> = {
  name: "Product name",
  description: "Description",
  price: "Price",
  currency: "Currency",
  category: "Category",
  stock: "Stock",
  sku: "SKU",
  roleTag: "Role tag",
  isActive: "Active",
  regulatoryClass: "Regulatory class",
  labelDocumentUrl: "Label document URL",
  requiresApplicatorCredential: "Requires applicator credential",
  imageUrls: "Image URLs",
  registrationNumber: "Registration number",
  registrationCountry: "Registration country",
  activeIngredient: "Active ingredient",
  formulation: "Formulation",
};

/** Case/space/punctuation-insensitive header aliases used to pre-fill the mapping. */
export const COLUMN_ALIASES: Record<TemplateColumn, string[]> = {
  name: ["name", "productname", "product", "producttitle"],
  description: ["description", "desc", "details", "productdescription"],
  price: ["price", "unitprice", "cost"],
  currency: ["currency", "curr", "currencycode"],
  category: ["category", "categoryname", "productcategory"],
  stock: ["stock", "quantity", "qty", "inventory", "stocklevel", "onhand"],
  sku: ["sku", "productsku", "itemcode"],
  roleTag: ["roletag", "role", "producttag"],
  isActive: ["isactive", "active", "enabled", "published"],
  regulatoryClass: ["regulatoryclass", "regulatory", "useclass"],
  labelDocumentUrl: ["labeldocumenturl", "approvedlabelurl", "labelurl", "label", "labeldocument"],
  requiresApplicatorCredential: ["requiresapplicatorcredential", "applicatorcredential", "applicatorrequired", "requirescredential"],
  imageUrls: ["imageurls", "images", "imageurl", "image", "photos", "pictures"],
  registrationNumber: ["registrationnumber", "regno", "registration", "epareg"],
  registrationCountry: ["registrationcountry", "regcountry"],
  activeIngredient: ["activeingredient", "ai", "activesubstance"],
  formulation: ["formulation", "formulationtype"],
};

export const FAILURE_COLUMN = "failureReason";

export const IMPORT_EVENT_NAME = "product-import/job.queued.v1";
export const IMPORT_PATH = "/dashboard/products/import";
export const IMPORT_ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;

export function mbText(bytes: number): string {
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
}
