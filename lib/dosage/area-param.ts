// Module 10.1 - pure, client-safe calculator bounds. The exact bounds live in ./exact (MIN/MAX_AREA_ACRES_EXACT); these are the same numbers.
export const MIN_AREA_ACRES = 0.005;
export const MAX_AREA_ACRES = 100000;

/** A positive dose that would round to "0" is shown as "< 0.01" (a literal 0 reads as "no product needed"). */
export function formatDoseQuantity(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "0";
  if (n > 0 && Number(n.toFixed(2)) === 0) return "< 0.01";
  return formatNumber(n);
}

export function formatNumber(n: number, maxDecimals = 2): string {
  return String(Number(n.toFixed(maxDecimals)));
}
