// Module 9.3 (SRS 3.8) - pure, client-safe constants, types and validation for the Dosage
// Calculator configuration. No server imports: forms use the same parsers for inline errors and
// the API routes re-run them as the authoritative check (never trust the input's min/max alone).

export const DOSAGE_BASE_PATH = "/dashboard/dosage-calculator";
export const CROPS_PATH = `${DOSAGE_BASE_PATH}/crops`;
export const PRODUCTS_PATH = `${DOSAGE_BASE_PATH}/products`;
export const SEVERITY_PATH = `${DOSAGE_BASE_PATH}/severity`;

export const MULTIPLIER_MIN = 0.1;
export const MULTIPLIER_MAX = 5.0;
export const MULTIPLIER_ERROR = "Multiplier must be between 0.1 and 5.0.";
export const MAX_CROPS = 100;
export const MAX_DESCRIPTION = 500;

export const SEVERITY_LEVELS = ["low", "moderate", "severe"] as const;
export type SeverityLevel = (typeof SEVERITY_LEVELS)[number];
export const SEVERITY_LABELS: Record<SeverityLevel, string> = {
  low: "Low",
  moderate: "Moderate",
  severe: "Severe",
};
export const SEVERITY_HINTS: Record<SeverityLevel, string> = {
  low: "Preventative or early signs.",
  moderate: "Visible damage, active pests.",
  severe: "Critical damage, immediate action.",
};

// Unit vocabulary: the legacy data/calculator-data.ts used "Liters" and "kg"; the spec adds
// Milliliters and Grams. Stored as an enum, displayed with the short symbol.
export const DOSAGE_UNITS = ["liters", "milliliters", "kilograms", "grams"] as const;
export type DosageUnitValue = (typeof DOSAGE_UNITS)[number];
export const DOSAGE_UNIT_LABELS: Record<DosageUnitValue, string> = {
  liters: "Liters",
  milliliters: "Milliliters",
  kilograms: "Kilograms",
  grams: "Grams",
};
export const DOSAGE_UNIT_SYMBOLS: Record<DosageUnitValue, string> = {
  liters: "L",
  milliliters: "mL",
  kilograms: "kg",
  grams: "g",
};

export function formatBaseDose(value: number, unit: DosageUnitValue): string {
  return `${Number(value.toFixed(3))} ${DOSAGE_UNIT_SYMBOLS[unit]}`;
}

export function formatMultiplier(value: number): string {
  return `×${Number(value.toFixed(2))}`;
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; message: string };

/** Accepts a number or a numeric string; enforces the inclusive 0.1-5.0 bound, max 2 decimals. */
export function parseMultiplier(raw: unknown): ParseResult<number> {
  let n: number;
  if (typeof raw === "number") n = raw;
  else if (typeof raw === "string" && raw.trim() !== "") n = Number(raw);
  else return { ok: false, message: MULTIPLIER_ERROR };
  if (!Number.isFinite(n) || n < MULTIPLIER_MIN || n > MULTIPLIER_MAX) return { ok: false, message: MULTIPLIER_ERROR };
  if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-9) {
    return { ok: false, message: "Multiplier can have at most 2 decimal places." };
  }
  return { ok: true, value: Math.round(n * 100) / 100 };
}

export interface CropInput {
  name: string;
  icon: string;
  multiplier: number;
}

export function parseCropInput(body: unknown): ParseResult<CropInput> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, message: "Invalid crop data." };
  const b = body as Record<string, unknown>;
  const allowed = new Set(["name", "icon", "multiplier"]);
  for (const k of Object.keys(b)) if (!allowed.has(k)) return { ok: false, message: `Unknown field "${k}".` };
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (name.length < 1 || name.length > 60) return { ok: false, message: "Crop name must be 1-60 characters." };
  const icon = typeof b.icon === "string" ? b.icon.trim() : "";
  if (icon.length < 1 || icon.length > 40) return { ok: false, message: "Choose an icon for this crop." };
  const m = parseMultiplier(b.multiplier);
  if (!m.ok) return m;
  return { ok: true, value: { name, icon, multiplier: m.value } };
}

export interface SeverityInput {
  low: number;
  moderate: number;
  severe: number;
}

export type SeverityParseResult =
  | { ok: true; value: SeverityInput }
  | { ok: false; message: string; field?: SeverityLevel };

export function parseSeverityInput(body: unknown): SeverityParseResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, message: "Invalid severity data." };
  const b = body as Record<string, unknown>;
  for (const k of Object.keys(b)) {
    if (!(SEVERITY_LEVELS as readonly string[]).includes(k)) return { ok: false, message: `Unknown field "${k}".` };
  }
  const out: Partial<SeverityInput> = {};
  for (const level of SEVERITY_LEVELS) {
    const m = parseMultiplier(b[level]);
    if (!m.ok) return { ok: false, message: `${SEVERITY_LABELS[level]}: ${m.message}`, field: level };
    out[level] = m.value;
  }
  return { ok: true, value: out as SeverityInput };
}

export interface DosageConfigInput {
  productId: string;
  baseDoseValue: number;
  baseDoseUnit: DosageUnitValue;
  description: string;
}

export function parseBaseDoseValue(raw: unknown): ParseResult<number> {
  let n: number;
  if (typeof raw === "number") n = raw;
  else if (typeof raw === "string" && raw.trim() !== "") n = Number(raw);
  else return { ok: false, message: "Enter a base dose greater than 0." };
  if (!Number.isFinite(n) || n <= 0) return { ok: false, message: "Enter a base dose greater than 0." };
  if (n > 100000) return { ok: false, message: "Base dose is too large." };
  if (Math.abs(n * 1000 - Math.round(n * 1000)) > 1e-6) return { ok: false, message: "Base dose can have at most 3 decimal places." };
  return { ok: true, value: Math.round(n * 1000) / 1000 };
}

export function parseDosageConfigInput(body: unknown, opts: { requireProductId: boolean }): ParseResult<DosageConfigInput> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, message: "Invalid dosage data." };
  const b = body as Record<string, unknown>;
  // On edit the product link is immutable, so productId is not an accepted key there at all.
  const allowed = new Set(opts.requireProductId ? ["productId", "baseDoseValue", "baseDoseUnit", "description"] : ["baseDoseValue", "baseDoseUnit", "description"]);
  for (const k of Object.keys(b)) {
    if (!allowed.has(k)) {
      return {
        ok: false,
        message: k === "productId" ? "The product of an existing dosage config cannot be changed." : `Unknown field "${k}".`,
      };
    }
  }
  const productId = typeof b.productId === "string" ? b.productId : "";
  if (opts.requireProductId && !productId) return { ok: false, message: "Choose a product." };
  const v = parseBaseDoseValue(b.baseDoseValue);
  if (!v.ok) return v;
  const unit = b.baseDoseUnit;
  if (typeof unit !== "string" || !(DOSAGE_UNITS as readonly string[]).includes(unit)) {
    return { ok: false, message: "Choose a dose unit." };
  }
  const description = typeof b.description === "string" ? b.description.trim() : "";
  if (description.length > MAX_DESCRIPTION) return { ok: false, message: `Description must be at most ${MAX_DESCRIPTION} characters.` };
  return { ok: true, value: { productId, baseDoseValue: v.value, baseDoseUnit: unit as DosageUnitValue, description } };
}

// ---- DTOs ----
export interface CropDTO {
  id: string;
  name: string;
  icon: string;
  multiplier: number;
}

export interface DosageConfigDTO {
  id: string;
  productId: string;
  productName: string;
  productImage: string | null;
  baseDoseValue: number;
  baseDoseUnit: DosageUnitValue;
  description: string;
}

export interface UnconfiguredProductDTO {
  id: string;
  name: string;
  image: string | null;
}

/** The dosage formula, unchanged from the legacy calculator: baseDose x acres x crop x severity. */
export function computeRequiredQuantity(args: {
  baseDose: number;
  areaInAcres: number;
  cropMultiplier: number;
  severityMultiplier: number;
}): number {
  return args.baseDose * args.areaInAcres * args.cropMultiplier * args.severityMultiplier;
}
