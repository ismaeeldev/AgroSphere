// F-1730/F-1732: the traceability text printed under an invoice or packing-slip line: lot, best-before and registration number (all snapshots from the sale).
export function lineTraceDetail(i: { lotNumber?: string | null; lotExpiryDate?: Date | string | null; registrationNumber?: string | null }): string | null {
  const parts: string[] = [];
  if (i.lotNumber) parts.push("Lot: " + i.lotNumber);
  if (i.lotExpiryDate) parts.push("Best before: " + (i.lotExpiryDate instanceof Date ? i.lotExpiryDate.toISOString() : String(i.lotExpiryDate)).slice(0, 10));
  if (i.registrationNumber) parts.push("Reg. No.: " + i.registrationNumber);
  return parts.length ? parts.join("  |  ") : null;
}
