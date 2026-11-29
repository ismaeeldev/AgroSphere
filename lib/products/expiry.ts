// F-1000/F-1300: a product whose stock-on-hand best-before date is before today (UTC calendar day) must never be sold. The date is a plain
// calendar date (stored as DATE); the last valid day is the date itself, so the product expires the day AFTER it.
export function isStockExpired(stockExpiryDate: Date | string | null | undefined, now: Date = new Date()): boolean {
  if (!stockExpiryDate) return false;
  const d = typeof stockExpiryDate === "string" ? stockExpiryDate.slice(0, 10) : stockExpiryDate.toISOString().slice(0, 10);
  return d < now.toISOString().slice(0, 10);
}
