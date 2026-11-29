// F-1053: customer tax ID / GST / VAT number. Shared by checkout and the saved-profile value.
// Generic shape check (letters, digits, space . - /; 5 to 40 chars, at least one digit) plus one strict country rule: an Indian GSTIN
// (15 characters starting with a 2-digit state code) must match the official pattern when it looks like one.
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function normaliseTaxId(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

/** Returns an error message, or null when valid. Empty is valid (the field is optional). */
export function taxIdError(raw: string): string | null {
  const v = normaliseTaxId(raw);
  if (!v) return null;
  if (v.length > 40 || !/^[A-Za-z0-9][A-Za-z0-9 .\-\/]*$/.test(v)) return "Tax ID can use letters, digits, spaces and . - / only (max 40).";
  if (v.length < 5 || !/[0-9]/.test(v)) return "That does not look like a tax ID (at least 5 characters including a digit).";
  const compact = v.replace(/[ .\-\/]/g, "").toUpperCase();
  if (/^[0-9]{2}[A-Z]/.test(compact) && compact.length === 15 && !GSTIN.test(compact)) return "That GSTIN is not in the official format (for example 27ABCDE1234F1Z5).";
  return null;
}
