// Module 10.1 - the Area pre-fill receiving contract (consumed by Module 10.4's link
// `/precision-dose?areaAcres={value}&fieldId={id}`). Pure and client-safe.
export const MIN_AREA_ACRES = 0.1;
export const MAX_AREA_ACRES = 100000;

/** A positive, finite number within bounds, or null (caller then ignores areaAcres AND fieldId). */
export function parseAreaParam(raw: string | string[] | undefined): number | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (typeof v !== "string" || !/^\d+(\.\d+)?$/.test(v.trim())) return null;
  const n = Number(v.trim());
  if (!Number.isFinite(n) || n <= 0 || n > MAX_AREA_ACRES) return null;
  return Math.round(n * 1000) / 1000;
}

export function formatNumber(n: number, maxDecimals = 2): string {
  return String(Number(n.toFixed(maxDecimals)));
}
