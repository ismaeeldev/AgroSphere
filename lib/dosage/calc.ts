// SF3/SF4: the calculator's client-safe helpers: area units (display + validation), saved inputs from the URL / localStorage.
// The dose maths itself lives in ./plan (exact BigInt rationals). Nothing here feeds a float into a dose.
import { EXACT_AREA_UNITS, ACRES_PER_UNIT_EXACT, toNumberApprox, toFixedString, div, parseDecimal, mul, type ExactAreaUnit } from "./exact";
import { isDoseMethod, parseArea, type DoseMethod } from "./plan";
import type { SeverityLevel } from "./shared";

export { MAX_PACKS, TANK_SIZES_LITERS, DEFAULT_TANK_LITERS } from "./plan";

/** F-2755: the farmer's own tank may be any size from 5 to 1000 L (one decimal place), not only the presets. */
export const MIN_TANK_LITERS = 5;
export const MAX_TANK_LITERS = 1000;
export function isValidTankLiters(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= MIN_TANK_LITERS && n <= MAX_TANK_LITERS && Math.abs(n * 10 - Math.round(n * 10)) < 1e-9;
}

export const AREA_UNITS = EXACT_AREA_UNITS;
export type AreaUnit = ExactAreaUnit;
export const AREA_UNIT_LABELS: Record<AreaUnit, { one: string; many: string; short: string }> = {
  acre: { one: "acre", many: "acres", short: "ac" },
  hectare: { one: "hectare", many: "hectares", short: "ha" },
  kanal: { one: "kanal", many: "kanal", short: "kanal" },
  marla: { one: "marla", many: "marla", short: "marla" },
  sqm: { one: "sq m", many: "sq m", short: "m2" },
};
export const isAreaUnit = (v: unknown): v is AreaUnit => typeof v === "string" && (AREA_UNITS as readonly string[]).includes(v);

/** The same area in another unit, for the "Same as ..." hint (display only, 2 decimals, exact rational underneath). */
export function convertAreaText(text: string, from: AreaUnit, to: AreaUnit, decimals = 2): string | null {
  const v = parseDecimal(text);
  if (!v) return null;
  const out = div(mul(v, ACRES_PER_UNIT_EXACT[from]), ACRES_PER_UNIT_EXACT[to]);
  return toFixedString(out, decimals, true);
}

export type AreaCheck = { ok: true; acres: number } | { ok: false; message: string };
/** Browser-side validation message for the typed area (same rule the exact engine applies). acres is approximate, for display only. */
export function checkArea(raw: string | number, unit: AreaUnit): AreaCheck {
  const r = parseArea(typeof raw === "number" ? String(raw) : raw, unit);
  return r.ok ? { ok: true, acres: toNumberApprox(r.acres) } : { ok: false, message: r.message };
}

/** Up to `max` decimals, no trailing zeros, never "NaN" / "Infinity". Display only. */
export function formatCompact(n: number, max = 2): string {
  if (!Number.isFinite(n)) return "0";
  return String(Number(n.toFixed(max)));
}

// ---- inputs that arrive in the URL / localStorage ------------------------------------------------------------------------
export interface SavedInputs {
  cropId?: string;
  productId?: string;
  severity?: SeverityLevel;
  area?: string;
  unit?: AreaUnit;
  tank?: number;
  method?: DoseMethod;
  system?: "metric" | "imperial";
  stage?: string;
  target?: string;
  seedKg?: string;
}

const SEVERITIES = ["low", "moderate", "severe"];
/** Defensive parse of untrusted JSON (localStorage) or query values into a SavedInputs. Unknown / bad parts are dropped. */
export function parseSavedInputs(raw: unknown): SavedInputs {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const out: SavedInputs = {};
  if (typeof r.cropId === "string" && r.cropId.length > 0 && r.cropId.length <= 64) out.cropId = r.cropId;
  if (typeof r.productId === "string" && r.productId.length > 0 && r.productId.length <= 64) out.productId = r.productId;
  if (typeof r.severity === "string" && SEVERITIES.includes(r.severity)) out.severity = r.severity as SeverityLevel;
  if (typeof r.area === "string" || typeof r.area === "number") {
    const c = checkArea(r.area, isAreaUnit(r.unit) ? r.unit : "acre");
    if (c.ok) out.area = String(r.area);
  }
  if (isAreaUnit(r.unit)) out.unit = r.unit;
  if (isValidTankLiters(r.tank)) out.tank = r.tank;
  if (isDoseMethod(r.method)) out.method = r.method;
  if (r.system === "metric" || r.system === "imperial") out.system = r.system;
  if (typeof r.stage === "string" && r.stage.length > 0 && r.stage.length <= 40) out.stage = r.stage;
  if (typeof r.target === "string" && r.target.length > 0 && r.target.length <= 40) out.target = r.target;
  if (typeof r.seedKg === "string" && /^\d{1,7}([.,]\d{1,6})?$/.test(r.seedKg.trim())) out.seedKg = r.seedKg.trim();
  return out;
}

/** Query-string flavour: ?product= &crop= &severity= &area= &unit= &method= &tank= (and the AI assistant's legacy ?areaAcres=). */
export function savedInputsFromQuery(q: Record<string, string | string[] | undefined>): SavedInputs {
  const one = (k: string) => (typeof q[k] === "string" ? (q[k] as string) : undefined);
  const areaAcres = one("areaAcres");
  const base: Record<string, unknown> = { productId: one("product"), cropId: one("crop"), severity: one("severity"), area: one("area") ?? areaAcres, unit: one("unit") ?? (areaAcres ? "acre" : undefined), method: one("method"), system: one("system"), stage: one("stage"), target: one("target"), seedKg: one("seedkg") };
  const tankText = one("tank");
  if (tankText !== undefined && /^\d{1,4}$/.test(tankText)) base.tank = Number(tankText);
  return parseSavedInputs(base);
}


