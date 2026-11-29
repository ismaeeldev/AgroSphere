// F-2703: document audience. Customers' chat only ever retrieves "customer" documents; "staff" documents (price lists with margins,
// internal SOPs) are stored and searchable by nobody but staff tooling.
export const DOCUMENT_AUDIENCES = ["customer", "staff"] as const;
export type DocumentAudience = (typeof DOCUMENT_AUDIENCES)[number];

export function isDocumentAudience(v: unknown): v is DocumentAudience {
  return typeof v === "string" && (DOCUMENT_AUDIENCES as readonly string[]).includes(v);
}

/** What a NEW document gets when the caller did not choose: private. The upload API itself refuses a missing choice. */
export const DEFAULT_NEW_DOCUMENT_AUDIENCE: DocumentAudience = "staff";

export const AUDIENCE_LABELS: Record<DocumentAudience, string> = {
  customer: "Customers can see answers from this",
  staff: "Staff only (never used for customers)",
};
