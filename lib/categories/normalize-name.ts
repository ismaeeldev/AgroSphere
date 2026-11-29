// Category-name normalisation shared by POST, PATCH and check-name: NFC, strip zero-width /
// invisible characters, collapse whitespace, trim — so look-alike duplicates are blocked.
export function normalizeCategoryName(raw: string): string {
  return raw
    .normalize("NFC")
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
