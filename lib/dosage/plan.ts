// SF4: the dose plan, in exact arithmetic (see ./exact). The rule of this module: it REFUSES rather than guesses. No verified guidance,
// an unsupported method, an unparseable area or a missing multiplier gives `{ ok: false }` with a message for the farmer, never a number.
// The dose per acre is capped at the label maximum the store entered when it verified the guidance. Pure: no server imports, so the
// browser renders the live result from it and the server action re-runs it as the authoritative check.
import {
  ACRES_PER_UNIT_EXACT, EXACT_AREA_UNITS, MAX_AREA_ACRES_EXACT, MIN_AREA_ACRES_EXACT, ONE, TO_BASE_EXACT, ceilRat, cmp, div, formatLiters, formatQty, fromDbNumber, gt, isPositive,
  lt, minRat, mul, toNumberApprox, parseDecimal, qtyText, rat, sub, toFixedString, type DoseUnit, type ExactAreaUnit, type Qty, type Rat, type UnitSystem,
} from "./exact";

export const DOSE_METHODS = ["foliar", "soil", "drip", "seed"] as const;
export type DoseMethod = (typeof DOSE_METHODS)[number];
export const METHOD_LABELS: Record<DoseMethod, string> = { foliar: "Foliar spray", soil: "Soil application", drip: "Drip / fertigation", seed: "Seed treatment" };
export const isDoseMethod = (v: unknown): v is DoseMethod => typeof v === "string" && (DOSE_METHODS as readonly string[]).includes(v);

export const MAX_PACKS = 99; // same cap as the cart's per-line quantity
export const TANK_SIZES_LITERS = [10, 12, 15, 16, 18, 20, 25, 200, 400] as const;
export const DEFAULT_TANK_LITERS = 16; // the common knapsack sprayer
export const MIN_WATER_LITERS_PER_ACRE = 10;
export const MAX_WATER_LITERS_PER_ACRE = 5000;
export const HIGH_COMBINED_MULTIPLIER = rat(4);
export const LARGE_FIELD_ACRES = rat(500);

/** The slice of a store's dosage config the maths needs (matches DosageConfigDTO; numbers carry at most the DB's decimals). */
export interface PlanConfig {
  baseDoseValue: number; // <= 3 decimals
  baseDoseUnit: DoseUnit;
  maxDoseValue: number | null; // <= 3 decimals, the label maximum per acre
  packSizeValue: number | null; // <= 3 decimals, in baseDoseUnit
  waterLitersPerAcre: number | null; // <= 1 decimal
  sprayCount: number | null;
  sprayIntervalDays: number | null;
  preHarvestDays: number | null;
  reentryHours: number | null;
  maxApplicationsPerSeason: number | null;
  methods: readonly string[];
  guidanceSource: string | null;
  guidanceVerifiedAt: string | Date | null;
  /** Optional per-product multipliers (2 decimals). When a list is non-empty the farmer must choose an entry. */
  stageMultipliers?: readonly { name: string; multiplier: number }[];
  targetMultipliers?: readonly { name: string; multiplier: number }[];
  /** Label rate per 100 kg of seed (in baseDoseUnit), <= 3 decimals. Required for the seed method. */
  seedDosePer100kg?: number | null;
}

export interface PlanInput {
  config: PlanConfig;
  /** 2-decimal multipliers (CropOption / Tenant severity columns). */
  cropMultiplier: number;
  severityMultiplier: number;
  /** What the farmer typed, in `areaUnit`. Comma or dot decimals. */
  areaText: string;
  areaUnit: ExactAreaUnit;
  method: DoseMethod;
  /** Names picked from the config lists. Required when the config has such a list (seed treatment ignores them). */
  stageName?: string | null;
  targetName?: string | null;
  /** Seed treatment only: kilograms of seed typed by the farmer (replaces the area). */
  seedKgText?: string;
  tankLiters?: number | null;
  /** Farmer's own spray-water volume per acre; null = the store's. */
  waterLitersPerAcre?: number | null;
  system?: UnitSystem;
  /** Product price as the DB decimal (2 places) and its stock, for the cost line. */
  price?: number | null;
  stock?: number | null;
}

export type RefusalCode = "unverified" | "invalid_area" | "area_out_of_range" | "method_unsupported" | "invalid_input" | "invalid_water" | "selection_required" | "invalid_seed" | "crop_not_on_label";
export interface Refusal { ok: false; code: RefusalCode; message: string }

export type DoseWarningCode = "capped_at_label" | "high_dose" | "large_field" | "tiny_dose" | "many_packs" | "applications_capped" | "restricted" | "stock_short";
export interface DoseWarning { code: DoseWarningCode; message: string }

export interface WorkingLine { label: string; formula: string; result: string }

export interface DosePlan {
  ok: true;
  system: UnitSystem;
  method: DoseMethod;
  /** "area": dose per acre x acres. "seed": label rate per 100 kg x kilograms of seed. */
  basis: "area" | "seed";
  /** Acres (or kilograms of seed) as an exact decimal string with up to 6 places. */
  acres: string;
  stage: string | null;
  target: string | null;
  /** Dose per acre BEFORE the label cap, and the dose actually used. */
  perAcreRequested: Qty;
  perAcre: Qty;
  cappedAtLabel: boolean;
  /** One application, whole field. */
  total: Qty;
  packs: number | null;
  packSize: Qty | null;
  /** Product left over after one application's packs. */
  leftover: Qty | null;
  overPackLimit: boolean;
  /** Foliar only. */
  tank: { waterPerAcreValue: number; liters: number; tanks: number; waterTotal: string; perTank: Qty; perTankIsFull: boolean; lastTank: { water: string; amount: Qty } | null; /** Fill of the last tank, 0..1: for the illustration only. */ lastFraction: number; waterPerAcre: string } | null;
  applications: number | null;
  applicationsCapped: boolean;
  maxApplications: number | null;
  seasonTotal: Qty | null;
  seasonPacks: number | null;
  intervalDays: number | null;
  preHarvestDays: number | null;
  reentryHours: number | null;
  /** Cart cost for `packs` at the live price in minor units (2-decimal currencies); null without a price or pack size. */
  costMinor: number | null;
  warnings: DoseWarning[];
  working: WorkingLine[];
  /** "1.25 L" style one-liner of the headline total, for aria-live and sharing. */
  headline: string;
}

export type PlanResult = DosePlan | Refusal;

const refuse = (code: RefusalCode, message: string): Refusal => ({ ok: false, code, message });

/** True only when the store has signed the guidance off against the label: a source, a verification date and the label maximum. */
/** F-2758: a sign-off expires after 12 months; labels change, so the store must verify the guidance again. */
export const GUIDANCE_MAX_AGE_DAYS = 365;

export function isGuidanceVerified(c: Pick<PlanConfig, "guidanceSource" | "guidanceVerifiedAt" | "maxDoseValue">, now: Date = new Date()): boolean {
  if (!c.guidanceVerifiedAt || !c.guidanceSource || c.guidanceSource.trim().length === 0 || c.maxDoseValue === null || !(c.maxDoseValue > 0)) return false;
  const verifiedAt = new Date(c.guidanceVerifiedAt).getTime();
  if (!Number.isFinite(verifiedAt)) return false;
  return now.getTime() - verifiedAt <= GUIDANCE_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
}

export const NO_GUIDANCE_MESSAGE = "This product has no verified dose guidance yet. Please contact the store for the right amount.";

/** Typed field size -> exact acres, with the same bounds on the browser and the server. */
export function parseArea(raw: string, unit: ExactAreaUnit): { ok: true; acres: Rat } | { ok: false; code: "invalid_area" | "area_out_of_range"; message: string } {
  if (!(EXACT_AREA_UNITS as readonly string[]).includes(unit)) return { ok: false, code: "invalid_area", message: "Choose a unit for the area." };
  const text = raw.trim();
  if (text === "") return { ok: false, code: "invalid_area", message: "Enter the size of your field." };
  const v = parseDecimal(text);
  if (!v) {
    // Say what is actually wrong instead of one catch-all sentence.
    const message = text.startsWith("-") ? "The area cannot be negative." : /[A-Za-z]/.test(text) ? "Type the area using digits only, for example 2.5." : "Enter a plain number without thousands commas, for example 1500 or 2.5.";
    return { ok: false, code: "invalid_area", message };
  }
  if (!isPositive(v)) return { ok: false, code: "invalid_area", message: "The area must be more than zero." };
  const acres = mul(v, ACRES_PER_UNIT_EXACT[unit]);
  if (lt(acres, MIN_AREA_ACRES_EXACT)) return { ok: false, code: "area_out_of_range", message: "That area is too small. Check the unit." };
  if (gt(acres, MAX_AREA_ACRES_EXACT)) return { ok: false, code: "area_out_of_range", message: "That area is too large. Check the unit." };
  return { ok: true, acres };
}

const dbRat = (n: number | null | undefined, decimals: number): Rat | null => (n === null || n === undefined ? null : fromDbNumber(n, decimals));
const intOrNull = (n: number | null | undefined) => (typeof n === "number" && Number.isInteger(n) && n >= 0 ? n : null);

export function computeDosePlan(i: PlanInput): PlanResult {
  const c = i.config;
  const system = i.system ?? "metric";
  if (!isGuidanceVerified(c)) return refuse("unverified", NO_GUIDANCE_MESSAGE);
  if (!isDoseMethod(i.method) || !c.methods.includes(i.method)) return refuse("method_unsupported", "This product is not recommended for that application method.");
  const seed = i.method === "seed";
  let area: { ok: true; acres: Rat };
  if (seed) {
    const kg = parseDecimal(i.seedKgText ?? "");
    if (!kg || !isPositive(kg) || gt(kg, rat(1000000)) || lt(kg, rat(1, 10))) return refuse("invalid_seed", "Enter the weight of your seed in kilograms (0.1 to 1,000,000).");
    area = { ok: true, acres: kg };
  } else {
    const a = parseArea(i.areaText, i.areaUnit);
    if (!a.ok) return refuse(a.code, a.message);
    area = a;
  }

  const base = seed ? dbRat(c.seedDosePer100kg ?? null, 3) : dbRat(c.baseDoseValue, 3);
  const maxDose = dbRat(c.maxDoseValue, 3);
  const crop = fromDbNumber(i.cropMultiplier, 2);
  const sev = fromDbNumber(i.severityMultiplier, 2);
  if (!base || !maxDose || !crop || !sev || !isPositive(base) || !isPositive(maxDose) || !isPositive(crop) || !isPositive(sev)) return refuse("invalid_input", "Some of this product's guidance is missing. Please contact the store.");

  const unit = c.baseDoseUnit;
  const q = (r: Rat) => formatQty(r, unit, system);
  const warnings: DoseWarning[] = [];
  const working: WorkingLine[] = [];
  const mulText = (r: Rat, d = 2) => toFixedString(r, d, true);

  // 1a. growth stage and target: required when the store defined a list, so the farmer never gets a rate for a question left unanswered
  let stageName: string | null = null;
  let targetName: string | null = null;
  let extra = ONE;
  let extraText = "";
  if (!seed) {
    for (const [list, picked, label, kind] of [[c.stageMultipliers ?? [], i.stageName ?? null, "growth stage", "stage"], [c.targetMultipliers ?? [], i.targetName ?? null, "target", "target"]] as const) {
      if (list.length === 0) continue;
      if (!picked) return refuse("selection_required", `Choose the ${label} to see the dose.`);
      const hit = list.find((e) => e.name === picked);
      const m = hit ? fromDbNumber(hit.multiplier, 2) : null;
      if (!hit || !m || !isPositive(m)) return refuse("invalid_input", `That ${label} is no longer offered. Please choose again.`);
      extra = mul(extra, m);
      extraText += ` x ${mulText(m)} (${hit.name})`;
      if (kind === "stage") stageName = hit.name; else targetName = hit.name;
    }
  }

  // 1. dose per acre (per 100 kg of seed for seed treatment), capped at the label maximum
  const requested = seed ? base : mul(mul(mul(base, crop), sev), extra);
  const cappedAtLabel = !seed && gt(requested, maxDose);
  const perAcre = cappedAtLabel ? maxDose : requested;
  if (seed) working.push({ label: "Label rate", formula: "per 100 kg of seed", result: qtyText(q(base)) });
  else working.push({ label: "Dose per acre", formula: `${qtyText(q(base))} x ${mulText(crop)} (crop) x ${mulText(sev)} (severity)${extraText}`, result: qtyText(q(requested)) });
  if (cappedAtLabel) {
    working.push({ label: "Label maximum", formula: `min(${qtyText(q(requested))}, ${qtyText(q(maxDose))})`, result: qtyText(q(perAcre)) });
    warnings.push({ code: "capped_at_label", message: `The dose was capped at the label maximum of ${qtyText(q(maxDose))} per acre. Never go above the label.` });
  }

  // 2. whole field, one application
  const total = seed ? div(mul(perAcre, area.acres), rat(100)) : mul(perAcre, area.acres);
  if (seed) working.push({ label: "Your seed", formula: `${qtyText(q(perAcre))} x ${toFixedString(area.acres, 4, true)} kg / 100`, result: qtyText(q(total)) });
  else working.push({ label: "Whole field, one application", formula: `${qtyText(q(perAcre))} x ${toFixedString(area.acres, 4, true)} acres`, result: qtyText(q(total)) });

  // 3. packs, rounded UP (never short), leftover
  const packSize = dbRat(c.packSizeValue, 3);
  let packs: number | null = null;
  let leftover: Qty | null = null;
  let overPackLimit = false;
  if (packSize && isPositive(packSize)) {
    const raw = ceilRat(div(total, packSize));
    const n = raw < 1n ? 1n : raw;
    overPackLimit = n > BigInt(MAX_PACKS);
    packs = overPackLimit ? MAX_PACKS + 1 : Number(n);
    leftover = q(sub(mul(packSize, rat(n)), total));
    working.push({ label: "Packs to buy", formula: `round up(${qtyText(q(total))} / ${qtyText(q(packSize))})`, result: `${n.toString()} ${n === 1n ? "pack" : "packs"}` });
    if (overPackLimit) warnings.push({ code: "many_packs", message: `You need more than ${MAX_PACKS} packs. Order in smaller lots or contact the store.` });
  }

  // 4. spray tank (foliar only)
  let tank: DosePlan["tank"] = null;
  if (i.method === "foliar") {
    const waterOwn = i.waterLitersPerAcre === null || i.waterLitersPerAcre === undefined ? null : dbRat(i.waterLitersPerAcre, 1);
    if (i.waterLitersPerAcre !== null && i.waterLitersPerAcre !== undefined && (!waterOwn || lt(waterOwn, rat(MIN_WATER_LITERS_PER_ACRE)) || gt(waterOwn, rat(MAX_WATER_LITERS_PER_ACRE)))) {
      return refuse("invalid_water", `Spray water must be between ${MIN_WATER_LITERS_PER_ACRE} and ${MAX_WATER_LITERS_PER_ACRE} litres per acre.`);
    }
    // F-2762: a tank size that was supplied but is not usable is refused, never silently replaced by the default.
    if (i.tankLiters !== null && i.tankLiters !== undefined && !(Number.isFinite(i.tankLiters) && i.tankLiters > 0 && i.tankLiters <= 5000 && Math.abs(i.tankLiters - Number(i.tankLiters.toFixed(1))) < 1e-9)) {
      return refuse("invalid_input", "Choose a spray tank size between 0.1 and 5000 litres.");
    }
    const water = waterOwn ?? dbRat(c.waterLitersPerAcre, 1);
    if (water && isPositive(water)) {
      const tankL = i.tankLiters ? fromDbNumber(i.tankLiters, 1) : rat(DEFAULT_TANK_LITERS);
      if (tankL && isPositive(tankL)) {
        const waterTotal = mul(water, area.acres);
        const tanks = ceilRat(div(waterTotal, tankL));
        const nTanks = tanks < 1n ? 1n : tanks;
        // The mix concentration is fixed by (dose per acre / water per acre), so a full tank holds perAcre x tank / water.
        const perTank = div(mul(perAcre, tankL), water);
        const lastWater = sub(waterTotal, mul(tankL, rat(nTanks - 1n)));
        const partial = nTanks > 1n && cmp(lastWater, tankL) < 0;
        const lastAmount = partial ? div(mul(perAcre, lastWater), water) : null;
        tank = {
          waterPerAcreValue: Number(toFixedString(water, 1, true)),
          liters: Number(toFixedString(tankL, 1, true)),
          tanks: Number(nTanks),
          waterTotal: formatLiters(waterTotal, system),
          perTank: q(perTank),
          perTankIsFull: !(nTanks === 1n && lt(waterTotal, tankL)),
          lastFraction: toNumberApprox(minRat(ONE, div(lastWater, tankL))),
          lastTank: partial && lastAmount ? { water: formatLiters(lastWater, system), amount: q(lastAmount) } : null,
          waterPerAcre: formatLiters(water, system),
        };
        working.push({ label: "Spray water", formula: `${formatLiters(water, system)} per acre x ${toFixedString(area.acres, 4, true)} acres`, result: formatLiters(waterTotal, system) });
        working.push({ label: "Tanks", formula: `round up(${formatLiters(waterTotal, system)} / ${formatLiters(tankL, system)})`, result: `${nTanks.toString()}` });
        working.push({ label: "Product per full tank", formula: `${qtyText(q(perAcre))} x ${formatLiters(tankL, system)} / ${formatLiters(water, system)}`, result: qtyText(q(perTank)) });
      }
    }
  }

  // 5. season: applications, capped at the label's seasonal limit
  const maxApps = intOrNull(c.maxApplicationsPerSeason);
  let applications = seed ? null : intOrNull(c.sprayCount);
  let applicationsCapped = false;
  if (applications !== null && maxApps !== null && applications > maxApps) {
    applications = maxApps;
    applicationsCapped = true;
    warnings.push({ code: "applications_capped", message: `The label allows at most ${maxApps} application${maxApps === 1 ? "" : "s"} per season.` });
  }
  let seasonTotal: Qty | null = null;
  let seasonPacks: number | null = null;
  if (applications !== null && applications > 0) {
    const st = mul(total, rat(applications));
    seasonTotal = q(st);
    if (packSize && isPositive(packSize)) {
      const sp = ceilRat(div(st, packSize));
      seasonPacks = Number(sp < 1n ? 1n : sp);
    }
  }

  // 6. cost at the live price (integer cents, half-up)
  let costMinor: number | null = null;
  const price = dbRat(i.price ?? null, 2);
  if (price && packs !== null && !overPackLimit) {
    const cents = mul(mul(price, rat(100)), rat(packs));
    costMinor = Number((cents.n * 2n + cents.d) / (cents.d * 2n));
  }

  // 7. sanity warnings
  if (!seed && gt(mul(mul(crop, sev), extra), HIGH_COMBINED_MULTIPLIER)) warnings.push({ code: "high_dose", message: "This is a high dose for this crop and severity. Re-check your choices and follow the product label." });
  if (!seed && gt(area.acres, LARGE_FIELD_ACRES)) warnings.push({ code: "large_field", message: "That is a very large field. Check that the area and unit are right." });
  if (lt(mul(total, TO_BASE_EXACT[unit]), ONE)) warnings.push({ code: "tiny_dose", message: "The dose is very small. Check the area and unit." });
  if (typeof i.stock === "number" && packs !== null && !overPackLimit && i.stock < packs) warnings.push({ code: "stock_short", message: i.stock > 0 ? `Only ${i.stock} in stock right now, so you cannot order all ${packs} packs yet.` : "This product is out of stock right now." });

  const totalQ = q(total);
  return {
    ok: true,
    system,
    method: i.method,
    basis: seed ? "seed" : "area",
    acres: toFixedString(area.acres, 6, true),
    stage: stageName,
    target: targetName,
    perAcreRequested: q(requested),
    perAcre: q(perAcre),
    cappedAtLabel,
    total: totalQ,
    packs,
    packSize: packSize ? q(packSize) : null,
    leftover,
    overPackLimit,
    tank,
    applications,
    applicationsCapped,
    maxApplications: maxApps,
    seasonTotal,
    seasonPacks,
    intervalDays: intOrNull(c.sprayIntervalDays),
    preHarvestDays: intOrNull(c.preHarvestDays),
    reentryHours: intOrNull(c.reentryHours),
    costMinor,
    warnings,
    working,
    headline: qtyText(totalQ),
  };
}
