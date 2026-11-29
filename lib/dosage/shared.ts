// Module 9.3 (SRS 3.8) - pure, client-safe constants, types and validation for the Dosage
// Calculator configuration. No server imports: forms use the same parsers for inline errors and
// the API routes re-run them as the authoritative check (never trust the input's min/max alone).

import { CATEGORY_ICON_NAME_LIST } from "@/lib/category-icons";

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

/**
 * `keepIcon` is the crop's CURRENT icon on edit: an icon outside the curated picker list (legacy or
 * seeded row) may stay as-is, but can only be CHANGED to a curated one (same rule as Categories).
 */
export function parseCropInput(body: unknown, keepIcon?: string): ParseResult<CropInput> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, message: "Invalid crop data." };
  const b = body as Record<string, unknown>;
  const allowed = new Set(["name", "icon", "multiplier"]);
  for (const k of Object.keys(b)) if (!allowed.has(k)) return { ok: false, message: `Unknown field "${k}".` };
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (name.length < 1 || name.length > 60) return { ok: false, message: "Crop name must be 1-60 characters." };
  const icon = typeof b.icon === "string" ? b.icon.trim() : "";
  if (icon.length < 1 || icon.length > 40 || (!CATEGORY_ICON_NAME_LIST.includes(icon) && icon !== keepIcon)) {
    return { ok: false, message: "Choose an icon for this crop." };
  }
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

export const MAX_PPE_NOTES = 300;
export const WATER_MAX = 5000;

/** Optional application guidance (SF3). null = not set. */
export interface DosageGuidanceInput {
  packSizeValue: number | null;
  waterLitersPerAcre: number | null;
  sprayCount: number | null;
  sprayIntervalDays: number | null;
  preHarvestDays: number | null;
  ppeNotes: string | null;
  // SF4 verified guidance. `verify` is a request flag (not stored): true stamps guidanceVerifiedAt = now, false clears it.
  maxDoseValue: number | null;
  maxApplicationsPerSeason: number | null;
  reentryHours: number | null;
  mixingNotes: string | null;
  storageNotes: string | null;
  restrictedUse: boolean;
  methods: string[];
  guidanceSource: string | null;
  guidanceVersion: string | null;
  verify: boolean;
  stageMultipliers: StageEntry[];
  targetMultipliers: TargetEntry[];
  seedDosePer100kg: number | null;
  incompatibleProductIds: string[];
}
export const TARGET_KINDS = ["pest", "disease", "weed", "nutrient"] as const;
export type TargetKind = (typeof TARGET_KINDS)[number];
export const TARGET_KIND_LABELS: Record<TargetKind, string> = { pest: "Pest", disease: "Disease", weed: "Weed", nutrient: "Nutrient" };
export interface StageEntry { name: string; multiplier: number }
export interface TargetEntry { name: string; kind: TargetKind; multiplier: number }
export const EMPTY_GUIDANCE: DosageGuidanceInput = { packSizeValue: null, waterLitersPerAcre: null, sprayCount: null, sprayIntervalDays: null, preHarvestDays: null, ppeNotes: null, maxDoseValue: null, maxApplicationsPerSeason: null, reentryHours: null, mixingNotes: null, storageNotes: null, restrictedUse: false, methods: ["foliar"], guidanceSource: null, guidanceVersion: null, verify: false, stageMultipliers: [], targetMultipliers: [], seedDosePer100kg: null, incompatibleProductIds: [] };
export const MAX_NOTES = 500;
export const GUIDANCE_METHODS = ["foliar", "soil", "drip", "seed"] as const;

export interface DosageConfigInput extends DosageGuidanceInput {
  productId: string;
  baseDoseValue: number;
  baseDoseUnit: DosageUnitValue;
  description: string;
}

const blank = (v: unknown) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

function optNumber(raw: unknown, label: string, o: { min: number; max: number; int?: boolean; decimals: number; exclusiveMin?: boolean }): ParseResult<number | null> {
  if (blank(raw)) return { ok: true, value: null };
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  const bad = o.int ? `${label} must be a whole number from ${o.min} to ${o.max}.` : `${label} must be more than ${o.exclusiveMin ? o.min : "or equal to " + o.min} and at most ${o.max}.`;
  if (!Number.isFinite(n) || n > o.max || (o.exclusiveMin ? n <= o.min : n < o.min)) return { ok: false, message: bad };
  if (o.int && !Number.isInteger(n)) return { ok: false, message: bad };
  if (!o.int && Math.abs(n * 10 ** o.decimals - Math.round(n * 10 ** o.decimals)) > 1e-6) return { ok: false, message: `${label} can have at most ${o.decimals} decimal place${o.decimals === 1 ? "" : "s"}.` };
  return { ok: true, value: o.int ? n : Math.round(n * 10 ** o.decimals) / 10 ** o.decimals };
}

function parseNamedMultipliers(raw: unknown, label: string, max: number, withKind: boolean): ParseResult<(StageEntry | TargetEntry)[]> {
  if (raw === undefined || raw === null) return { ok: true, value: [] };
  if (!Array.isArray(raw) || raw.length > max) return { ok: false, message: `${label} list can have at most ${max} entries.` };
  const out: (StageEntry | TargetEntry)[] = [];
  const seen = new Set<string>();
  for (const e of raw) {
    if (!e || typeof e !== "object" || Array.isArray(e)) return { ok: false, message: `${label}: invalid entry.` };
    const r = e as Record<string, unknown>;
    const name = typeof r.name === "string" ? r.name.trim() : "";
    if (name.length < 1 || name.length > 40) return { ok: false, message: `${label} names must be 1-40 characters.` };
    if (seen.has(name.toLowerCase())) return { ok: false, message: `${label} "${name}" is listed twice.` };
    seen.add(name.toLowerCase());
    const m = parseMultiplier(r.multiplier);
    if (!m.ok) return { ok: false, message: `${label} "${name}": ${m.message}` };
    if (withKind) {
      if (typeof r.kind !== "string" || !(TARGET_KINDS as readonly string[]).includes(r.kind)) return { ok: false, message: `${label} "${name}": choose pest, disease, weed or nutrient.` };
      out.push({ name, kind: r.kind as TargetKind, multiplier: m.value });
    } else out.push({ name, multiplier: m.value });
  }
  return { ok: true, value: out };
}

/** The optional guidance block. Blank / missing fields are null; present fields are range checked (same limits as the DB CHECKs). */
export function parseGuidanceInput(b: Record<string, unknown>): ParseResult<DosageGuidanceInput> {
  const pack = optNumber(b.packSizeValue, "Pack size", { min: 0, max: 100000, decimals: 3, exclusiveMin: true });
  if (!pack.ok) return pack;
  const water = optNumber(b.waterLitersPerAcre, "Spray water per acre", { min: 0, max: WATER_MAX, decimals: 1, exclusiveMin: true });
  if (!water.ok) return water;
  const sprays = optNumber(b.sprayCount, "Number of sprays", { min: 1, max: 12, int: true, decimals: 0 });
  if (!sprays.ok) return sprays;
  const interval = optNumber(b.sprayIntervalDays, "Days between sprays", { min: 1, max: 90, int: true, decimals: 0 });
  if (!interval.ok) return interval;
  const phi = optNumber(b.preHarvestDays, "Days before harvest", { min: 0, max: 365, int: true, decimals: 0 });
  if (!phi.ok) return phi;
  let ppe: string | null = null;
  if (!blank(b.ppeNotes)) {
    if (typeof b.ppeNotes !== "string") return { ok: false, message: "Safety notes must be text." };
    ppe = b.ppeNotes.trim();
    if (ppe.length > MAX_PPE_NOTES) return { ok: false, message: `Safety notes must be at most ${MAX_PPE_NOTES} characters.` };
  }
  const maxDose = optNumber(b.maxDoseValue, "Label maximum dose", { min: 0, max: 100000, decimals: 3, exclusiveMin: true });
  if (!maxDose.ok) return maxDose;
  const maxApps = optNumber(b.maxApplicationsPerSeason, "Maximum applications per season", { min: 1, max: 24, int: true, decimals: 0 });
  if (!maxApps.ok) return maxApps;
  const reentry = optNumber(b.reentryHours, "Re-entry interval", { min: 0, max: 720, int: true, decimals: 0 });
  if (!reentry.ok) return reentry;
  const note = (raw: unknown, label: string): ParseResult<string | null> => {
    if (blank(raw)) return { ok: true, value: null };
    if (typeof raw !== "string") return { ok: false, message: `${label} must be text.` };
    const t = raw.trim();
    return t.length > MAX_NOTES ? { ok: false, message: `${label} must be at most ${MAX_NOTES} characters.` } : { ok: true, value: t };
  };
  const mixing = note(b.mixingNotes, "Mixing warnings");
  if (!mixing.ok) return mixing;
  const storage = note(b.storageNotes, "Storage and disposal notes");
  if (!storage.ok) return storage;
  const source = note(b.guidanceSource, "Guidance source");
  if (!source.ok) return source;
  if (source.value && source.value.length > 200) return { ok: false, message: "Guidance source must be at most 200 characters." };
  const version = note(b.guidanceVersion, "Guidance version");
  if (!version.ok) return version;
  if (version.value && version.value.length > 60) return { ok: false, message: "Guidance version must be at most 60 characters." };
  if (b.restrictedUse !== undefined && typeof b.restrictedUse !== "boolean") return { ok: false, message: "Restricted use must be true or false." };
  let methods: string[] = ["foliar"];
  if (b.methods !== undefined) {
    if (!Array.isArray(b.methods) || b.methods.length < 1 || b.methods.length > 4 || !b.methods.every((m) => typeof m === "string" && (GUIDANCE_METHODS as readonly string[]).includes(m))) return { ok: false, message: "Choose at least one application method." };
    methods = [...new Set(b.methods as string[])];
  }
  if (b.verify !== undefined && typeof b.verify !== "boolean") return { ok: false, message: "Verify must be true or false." };
  const seedDose = optNumber(b.seedDosePer100kg, "Seed treatment rate", { min: 0, max: 100000, decimals: 3, exclusiveMin: true });
  if (!seedDose.ok) return seedDose;
  if (methods.includes("seed") && seedDose.value === null) return { ok: false, message: "Seed treatment needs a rate per 100 kg of seed." };
  const stages = parseNamedMultipliers(b.stageMultipliers, "Growth stage", 12, false);
  if (!stages.ok) return stages;
  const targets = parseNamedMultipliers(b.targetMultipliers, "Target", 20, true);
  if (!targets.ok) return targets;
  let incompatible: string[] = [];
  if (b.incompatibleProductIds !== undefined) {
    const ids = b.incompatibleProductIds;
    if (!Array.isArray(ids) || ids.length > 30 || !ids.every((x) => typeof x === "string" && x.length > 0 && x.length <= 64)) return { ok: false, message: "Choose valid products for the mixing exclusions." };
    incompatible = [...new Set(ids as string[])];
  }
  const verify = b.verify === true;
  if (verify && (!source.value || maxDose.value === null)) return { ok: false, message: "To verify guidance, enter the label maximum dose and where the guidance comes from." };
  return {
    ok: true,
    value: {
      packSizeValue: pack.value, waterLitersPerAcre: water.value, sprayCount: sprays.value, sprayIntervalDays: interval.value, preHarvestDays: phi.value, ppeNotes: ppe,
      maxDoseValue: maxDose.value, maxApplicationsPerSeason: maxApps.value, reentryHours: reentry.value, mixingNotes: mixing.value, storageNotes: storage.value,
      restrictedUse: b.restrictedUse === true, methods, guidanceSource: source.value, guidanceVersion: version.value, verify,
      stageMultipliers: stages.value as StageEntry[], targetMultipliers: targets.value as TargetEntry[], seedDosePer100kg: seedDose.value, incompatibleProductIds: incompatible,
    },
  };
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
  const GUIDANCE_KEYS = ["packSizeValue", "waterLitersPerAcre", "sprayCount", "sprayIntervalDays", "preHarvestDays", "ppeNotes", "maxDoseValue", "maxApplicationsPerSeason", "reentryHours", "mixingNotes", "storageNotes", "restrictedUse", "methods", "guidanceSource", "guidanceVersion", "verify", "seedDosePer100kg", "stageMultipliers", "targetMultipliers", "incompatibleProductIds"];
  const allowed = new Set(opts.requireProductId ? ["productId", "baseDoseValue", "baseDoseUnit", "description", ...GUIDANCE_KEYS] : ["baseDoseValue", "baseDoseUnit", "description", ...GUIDANCE_KEYS]);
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
  const g = parseGuidanceInput(b);
  if (!g.ok) return g;
  if (g.value.maxDoseValue !== null && g.value.maxDoseValue < v.value) return { ok: false, message: "The label maximum cannot be lower than the base dose." };
  return { ok: true, value: { productId, baseDoseValue: v.value, baseDoseUnit: unit as DosageUnitValue, description, ...g.value } };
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
  /** F-2752: crops named on the product label (empty = none recorded). The calculator offers only products that fit the chosen crop. */
  labelCrops?: string[];
  baseDoseValue: number;
  baseDoseUnit: DosageUnitValue;
  description: string;
  // SF3 optional guidance (null = the store did not set it).
  packSizeValue: number | null;
  waterLitersPerAcre: number | null;
  sprayCount: number | null;
  sprayIntervalDays: number | null;
  preHarvestDays: number | null;
  ppeNotes: string | null;
  // SF4 verified guidance
  maxDoseValue: number | null;
  maxApplicationsPerSeason: number | null;
  reentryHours: number | null;
  mixingNotes: string | null;
  storageNotes: string | null;
  restrictedUse: boolean;
  methods: string[];
  guidanceSource: string | null;
  guidanceVersion: string | null;
  /** ISO timestamp; null = not verified, so the storefront calculator refuses to print a dose. */
  guidanceVerifiedAt: string | null;
  stageMultipliers: StageEntry[];
  targetMultipliers: TargetEntry[];
  seedDosePer100kg: number | null;
  incompatibleProductIds: string[];
  /** From the Product itself: regulatoryClass = restricted_use, and its approved label link. Storefront only. */
  regulatoryRestricted?: boolean;
  approvedLabelUrl?: string | null;
  // Storefront-only extras (set by the storefront query, undefined on the dashboard).
  price?: number;
  currency?: string;
  stock?: number;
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
