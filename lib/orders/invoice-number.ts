// Pure (client-safe) invoice number formatting; invoice-pdf.ts re-exports it so the PDF and the register agree.
export function formatInvoiceNumber(n: number): string {
  return `INV-${String(n).padStart(6, "0")}`;
}
