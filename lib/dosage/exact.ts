// SF4: exact arithmetic for the dose calculator. Every quantity is a BigInt rational (numerator / denominator), so there is no float
// drift anywhere between the typed field size and the packs to buy. Rounding happens in exactly two places: ceil() for packs and tanks
// (never short) and half-up decimal rounding for what is DISPLAYED. No server imports: the client and the server action share it.

export interface Rat {
  readonly n: bigint;
  readonly d: bigint;
}

const gcd = (a: bigint, b: bigint): bigint => {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
};

export function rat(n: bigint | number, d: bigint | number = 1n): Rat {
  let nn = BigInt(n);
  let dd = BigInt(d);
  if (dd === 0n) throw new RangeError("zero denominator");
  if (dd < 0n) { nn = -nn; dd = -dd; }
  const g = gcd(nn, dd) || 1n;
  return { n: nn / g, d: dd / g };
}

export const ZERO = rat(0);
export const ONE = rat(1);
export const add = (a: Rat, b: Rat): Rat => rat(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Rat, b: Rat): Rat => rat(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a: Rat, b: Rat): Rat => rat(a.n * b.n, a.d * b.d);
export const div = (a: Rat, b: Rat): Rat => rat(a.n * b.d, a.d * b.n);
export const cmp = (a: Rat, b: Rat): -1 | 0 | 1 => { const l = a.n * b.d; const r = b.n * a.d; return l < r ? -1 : l > r ? 1 : 0; };
export const lt = (a: Rat, b: Rat) => cmp(a, b) < 0;
export const gt = (a: Rat, b: Rat) => cmp(a, b) > 0;
export const minRat = (a: Rat, b: Rat): Rat => (cmp(a, b) <= 0 ? a : b);
export const isPositive = (a: Rat) => a.n > 0n;

/** Smallest integer >= a (for a >= 0). */
export function ceilRat(a: Rat): bigint {
  const q = a.n / a.d;
  return a.n % a.d > 0n ? q + 1n : q;
}

/** a, rounded half-up to `decimals` places, as an integer count of 10^-decimals units (a >= 0). */
export function scaledRound(a: Rat, decimals: number): bigint {
  const scale = 10n ** BigInt(decimals);
  return (a.n * scale * 2n + a.d) / (a.d * 2n);
}

/** Fixed-decimal string (half-up). trim=true drops trailing zeros ("2.50" -> "2.5", "3.00" -> "3"). */
export function toFixedString(a: Rat, decimals: number, trim = false): string {
  const neg = a.n < 0n;
  const abs = rat(neg ? -a.n : a.n, a.d);
  const scaled = scaledRound(abs, decimals);
  const s = scaled.toString().padStart(decimals + 1, "0");
  const int = decimals === 0 ? s : s.slice(0, s.length - decimals);
  let frac = decimals === 0 ? "" : s.slice(s.length - decimals);
  if (trim) frac = frac.replace(/0+$/, "");
  return `${neg && scaled !== 0n ? "-" : ""}${int}${frac ? "." + frac : ""}`;
}

/** Approximate JS number, for charts / illustrations only. NEVER feed it back into the maths. */
export function toNumberApprox(a: Rat): number {
  return Number(a.n) / Number(a.d);
}

const DECIMAL_RE = /^(\d{1,12})(?:\.(\d{1,6}))?$/;

/** F-2750: a comma is a decimal comma only with 1-2 digits after it ("2,5"). "1,500" is a grouping comma or a typo: refuse, never read it as 1.5. */
function normaliseSeparator(t: string): string {
  if (!t.includes(",")) return t;
  return /^\d{1,12},\d{1,2}$/.test(t) ? t.replace(",", ".") : "";
}

/** F-2777: Arabic-Indic, Persian and Devanagari digits (and the Arabic decimal sign) read as ASCII, so an Urdu or Hindi keyboard's "۲.۵" is 2.5. */
export function toAsciiDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x0966))
    .replace(/٫/g, ".");
}

/** Strict decimal parse: digits with an optional "." or "," separator. No sign, exponent, spaces inside, "Infinity" or "NaN". */
export function parseDecimal(raw: string | number): Rat | null {
  const text = typeof raw === "number" ? (Number.isFinite(raw) && raw >= 0 && !/e/i.test(String(raw)) ? String(raw) : "") : normaliseSeparator(toAsciiDigits(raw.trim()));
  const m = DECIMAL_RE.exec(text);
  if (!m) return null;
  const frac = m[2] ?? "";
  return rat(BigInt(m[1] + frac), 10n ** BigInt(frac.length));
}

/** A DB / DTO number that is known to carry at most `decimals` places, to an exact rational. */
export function fromDbNumber(n: number, decimals: number): Rat | null {
  if (!Number.isFinite(n) || n < 0) return null;
  return parseDecimal(n.toFixed(decimals));
}

// ---- area -------------------------------------------------------------------------------------------------------------------
// Exact definitions: the international acre is 4046.8564224 m2 (exactly), 1 hectare = 10,000 m2, 1 kanal = 5,445 sq ft = 1/8 acre,
// 1 marla = 272.25 sq ft = 1/160 acre (20 marla = 1 kanal).
export const EXACT_AREA_UNITS = ["acre", "hectare", "kanal", "marla", "sqm"] as const;
export type ExactAreaUnit = (typeof EXACT_AREA_UNITS)[number];
const ACRE_M2_NUM = 40468564224n; // 4046.8564224 * 10^7
const ACRE_M2_SCALE = 10n ** 7n;
export const ACRES_PER_UNIT_EXACT: Record<ExactAreaUnit, Rat> = {
  acre: rat(1),
  hectare: rat(10000n * ACRE_M2_SCALE, ACRE_M2_NUM),
  kanal: rat(1, 8),
  marla: rat(1, 160),
  sqm: rat(ACRE_M2_SCALE, ACRE_M2_NUM),
};

// Field-size bounds in acres (0.005 acre ~ 20 m2 ~ 0.8 marla; 100,000 acres is far beyond any single field).
export const MIN_AREA_ACRES_EXACT = rat(5, 1000);
export const MAX_AREA_ACRES_EXACT = rat(100000);

// ---- quantities ---------------------------------------------------------------------------------------------------------------
export type DoseUnit = "liters" | "milliliters" | "kilograms" | "grams";
export type UnitSystem = "metric" | "imperial";
/** mL (volume) or g (mass) per one of the stored unit. */
export const TO_BASE_EXACT: Record<DoseUnit, Rat> = { liters: rat(1000), milliliters: rat(1), kilograms: rat(1000), grams: rat(1) };
export const isVolumeUnit = (u: DoseUnit) => u === "liters" || u === "milliliters";

// Exact US customary definitions.
const ML_PER_FLOZ = rat(295735295625n, 10_000_000_000n); // 29.5735295625 mL
const ML_PER_GAL = rat(3785411784n, 1_000_000n); // 3785.411784 mL
const G_PER_OZ = rat(28349523125n, 1_000_000_000n); // 28.349523125 g
const G_PER_LB = rat(45359237n, 100_000n); // 453.59237 g
export const LITERS_PER_US_GAL = rat(3785411784n, 1_000_000_000n);

export interface Qty {
  /** Display text of the number, e.g. "1.25". */
  value: string;
  /** "mL" | "L" | "g" | "kg" | "fl oz" | "gal US" | "oz" | "lb". */
  unit: string;
  /** True when the amount is positive but smaller than the display resolution ("< 0.001"). */
  tiny: boolean;
}

/** Decimals that keep ~3 significant digits for small amounts. */
const dec = (v: Rat): number => (lt(v, ONE) ? 3 : lt(v, rat(10)) ? 2 : lt(v, rat(100)) ? 1 : 0);

/** An amount (in its stored dosage unit) as a readable quantity in the chosen unit system. 1250 mL -> "1.25 L"; 0.4 kg -> "400 g". */
export function formatQty(amount: Rat, unit: DoseUnit, system: UnitSystem = "metric"): Qty {
  const base = mul(amount, TO_BASE_EXACT[unit]); // mL or g
  const volume = isVolumeUnit(unit);
  if (!isPositive(base)) return { value: "0", unit: volume ? (system === "metric" ? "mL" : "fl oz") : system === "metric" ? "g" : "oz", tiny: false };
  const pick = (v: Rat, u: string, d: number): Qty => {
    const min = rat(1, 10n ** BigInt(d));
    if (lt(v, min)) return { value: toFixedString(min, d, true), unit: u, tiny: true };
    return { value: toFixedString(v, d, true), unit: u, tiny: false };
  };
  if (system === "metric") {
    // F-2756: 999.5 and above would round to "1000 mL", so it is shown in the larger unit instead.
    if (!lt(base, rat(9995, 10))) return pick(div(base, rat(1000)), volume ? "L" : "kg", 2);
    return pick(base, volume ? "mL" : "g", dec(base));
  }
  if (volume) {
    if (!lt(base, ML_PER_GAL)) return pick(div(base, ML_PER_GAL), "gal US", 2);
    const v = div(base, ML_PER_FLOZ);
    return pick(v, "fl oz", dec(v));
  }
  if (!lt(base, G_PER_LB)) return pick(div(base, G_PER_LB), "lb", 2);
  const v = div(base, G_PER_OZ);
  return pick(v, "oz", dec(v));
}

export const qtyText = (q: Qty): string => (q.tiny ? `< ${q.value} ${q.unit}` : `${q.value} ${q.unit}`);

/** A spray-water volume in litres, shown in the chosen system. */
export function formatLiters(liters: Rat, system: UnitSystem = "metric"): string {
  if (system === "metric") return `${toFixedString(liters, lt(liters, rat(10)) ? 1 : 0, true)} L`;
  const gal = div(liters, LITERS_PER_US_GAL);
  return `${toFixedString(gal, lt(gal, rat(10)) ? 1 : 0, true)} gal US`;
}
