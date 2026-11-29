// F-1052: pure (client-safe) credit note number formatting, parallel to invoice-number.ts.
export function formatCreditNoteNumber(n: number): string {
  return `CN-${String(n).padStart(6, "0")}`;
}
