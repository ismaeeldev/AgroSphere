// SF4 dose calculator: exact (BigInt rational) maths. Golden cases for every conversion and rounding rule, refusal rules, property tests
// with a seeded PRNG. No DB, no network. Run: npx tsx tests/storefront/sf4-dose-exact.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeDosePlan, isGuidanceVerified, parseArea, MAX_PACKS, NO_GUIDANCE_MESSAGE, type PlanConfig, type PlanInput, type DosePlan } from "../../lib/dosage/plan";
import { formatQty, parseDecimal, rat, toFixedString, ceilRat, mul, div, EXACT_AREA_UNITS, ACRES_PER_UNIT_EXACT, qtyText } from "../../lib/dosage/exact";
import { convertAreaText } from "../../lib/dosage/calc";

let seed = 20261120;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const between = (a: number, b: number) => a + rnd() * (b - a);
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];

const cfg = (o: Partial<PlanConfig> = {}): PlanConfig => ({
  baseDoseValue: 2.5, baseDoseUnit: "milliliters", maxDoseValue: 10, packSizeValue: 250, waterLitersPerAcre: 200, sprayCount: 2, sprayIntervalDays: 14, preHarvestDays: 7,
  reentryHours: 24, maxApplicationsPerSeason: 3, methods: ["foliar", "soil", "drip"], guidanceSource: "Product label 2026", guidanceVerifiedAt: "2026-11-20T00:00:00.000Z", ...o,
});
const input = (o: Partial<PlanInput> = {}): PlanInput => ({ config: cfg(), cropMultiplier: 1.2, severityMultiplier: 1.5, areaText: "4", areaUnit: "acre", method: "foliar", tankLiters: 16, ...o });
const ok = (i: PlanInput): DosePlan => { const r = computeDosePlan(i); assert.ok(r.ok, JSON.stringify(r)); return r as DosePlan; };

describe("exact decimals", () => {
  it("parseDecimal is strict", () => {
    assert.deepEqual(parseDecimal("2,5"), rat(5, 2));
    assert.deepEqual(parseDecimal(" 0.125 "), rat(1, 8));
    for (const bad of ["", " ", "-1", "+1", "1e3", "1e999", "NaN", "Infinity", "1.2.3", "1,000.5", "0x10", "1 2", "1234567890123", "0.1234567", ".5", "5."]) assert.equal(parseDecimal(bad), null, bad);
    assert.equal(parseDecimal(NaN), null);
    assert.equal(parseDecimal(1e21), null);
  });
  it("half-up display rounding", () => {
    assert.equal(toFixedString(rat(5, 2), 0), "3");
    assert.equal(toFixedString(rat(1, 3), 2), "0.33");
    assert.equal(toFixedString(rat(2, 3), 2), "0.67");
    assert.equal(toFixedString(rat(1005, 1000), 2), "1.01");
    assert.equal(toFixedString(rat(250, 100), 2, true), "2.5");
    assert.equal(toFixedString(rat(3), 2, true), "3");
  });
  it("float traps: 0.3 / 0.1 is exactly 3 packs", () => {
    assert.ok(Math.ceil(0.3 / 0.1) === 3 || Math.ceil(0.30000000000000004 / 0.1) === 4, "documenting the float hazard");
    assert.equal(ceilRat(div(rat(3, 10), rat(1, 10))), 3n);
    const p = ok(input({ config: cfg({ baseDoseValue: 0.3, maxDoseValue: 1, packSizeValue: 0.1 }), cropMultiplier: 1, severityMultiplier: 1, areaText: "1" }));
    assert.equal(p.packs, 3);
    assert.equal(p.leftover!.value, "0");
  });
});

describe("area units (golden)", () => {
  it("exact definitions", () => {
    assert.deepEqual(ACRES_PER_UNIT_EXACT.kanal, rat(1, 8));
    assert.deepEqual(ACRES_PER_UNIT_EXACT.marla, rat(1, 160));
    assert.deepEqual(mul(rat(20), ACRES_PER_UNIT_EXACT.marla), ACRES_PER_UNIT_EXACT.kanal);
    // 4046.8564224 m2 is exactly one acre
    assert.deepEqual(mul(rat(40468564224n, 10_000_000n), ACRES_PER_UNIT_EXACT.sqm), rat(1));
    assert.equal(toFixedString(ACRES_PER_UNIT_EXACT.hectare, 6), "2.471054");
    assert.equal(toFixedString(ACRES_PER_UNIT_EXACT.sqm, 9), "0.000247105");
  });
  it("8 kanal = 160 marla = 1 acre in the plan", () => {
    const a = ok(input({ areaText: "8", areaUnit: "kanal" }));
    const b = ok(input({ areaText: "160", areaUnit: "marla" }));
    const c = ok(input({ areaText: "1", areaUnit: "acre" }));
    assert.equal(a.acres, "1");
    assert.equal(b.acres, "1");
    assert.equal(c.acres, "1");
    assert.equal(a.total.value, c.total.value);
  });
  it("hectare and square metre", () => {
    assert.equal(ok(input({ areaText: "1", areaUnit: "hectare" })).acres, "2.471054");
    assert.equal(ok(input({ areaText: "10000", areaUnit: "sqm" })).acres, "2.471054");
  });
  it("comma and dot decimals agree", () => {
    assert.deepEqual(ok(input({ areaText: "2,5" })).working, ok(input({ areaText: "2.5" })).working);
  });
  it("tiny and huge areas: bounds are exact, a marla is allowed", () => {
    assert.equal(parseArea("1", "marla").ok, true);
    assert.equal(parseArea("25", "sqm").ok, true);
    assert.equal(parseArea("0.004", "acre").ok, false);
    assert.equal(parseArea("0.005", "acre").ok, true);
    assert.equal(parseArea("100000", "acre").ok, true);
    assert.equal(parseArea("100000.000001", "acre").ok, false);
    for (const bad of ["", "0", "-2", "abc", "1e9", "NaN", "Infinity", "999999999999999"]) assert.equal(parseArea(bad, "acre").ok, false, bad);
  });
  it("unit change keeps the field", () => {
    assert.equal(convertAreaText("2", "acre", "hectare", 4), "0.8094");
    assert.equal(convertAreaText("1", "kanal", "marla", 4), "20");
    for (let i = 0; i < 500; i++) {
      const u = pick(EXACT_AREA_UNITS);
      const v = pick(EXACT_AREA_UNITS);
      const x = between(1, 5000).toFixed(2);
      const there = convertAreaText(x, u, v, 6)!;
      const back = Number(convertAreaText(there, v, u, 6));
      assert.ok(Math.abs(back - Number(x)) / Number(x) < 1e-2, `${x} ${u}->${v}`);
    }
  });
});

describe("dose plan (golden)", () => {
  it("2.5 mL x 1.2 x 1.5 over 4 acres: 4.5 mL/acre, 18 mL, 1 pack, 232 mL left, 50 tanks of 0.36 mL", () => {
    const p = ok(input());
    assert.equal(qtyText(p.perAcre), "4.5 mL");
    assert.equal(qtyText(p.total), "18 mL");
    assert.equal(p.packs, 1);
    assert.equal(qtyText(p.leftover!), "232 mL");
    assert.equal(p.tank!.tanks, 50);
    assert.equal(qtyText(p.tank!.perTank), "0.36 mL");
    assert.equal(p.tank!.lastTank, null);
    assert.equal(p.cappedAtLabel, false);
    assert.equal(p.applications, 2);
    assert.equal(p.seasonPacks, 1);
    assert.equal(p.headline, "18 mL");
  });
  it("the label maximum caps the dose and says so", () => {
    const p = ok(input({ config: cfg({ baseDoseValue: 5, maxDoseValue: 10 }), cropMultiplier: 2, severityMultiplier: 2, areaText: "1" }));
    assert.equal(p.cappedAtLabel, true);
    assert.equal(qtyText(p.perAcre), "10 mL");
    assert.equal(qtyText(p.perAcreRequested), "20 mL");
    assert.ok(p.warnings.some((w) => w.code === "capped_at_label"));
    assert.ok(p.working.some((l) => l.label === "Label maximum"));
  });
  it("partial last tank: 1 acre x 200 L/acre in 120 L tanks", () => {
    const p = ok(input({ areaText: "1", tankLiters: 120 }));
    assert.equal(p.tank!.tanks, 2);
    assert.equal(p.tank!.lastTank!.water, "80 L");
    assert.ok(Math.abs(p.tank!.lastFraction - 80 / 120) < 1e-9);
  });
  it("pack boundaries: exact multiple does not round up, one more unit does", () => {
    const exact = ok(input({ config: cfg({ baseDoseValue: 10, maxDoseValue: 10, packSizeValue: 10 }), cropMultiplier: 1, severityMultiplier: 1, areaText: "1" }));
    assert.equal(exact.packs, 1);
    const over = ok(input({ config: cfg({ baseDoseValue: 10.001, maxDoseValue: 20, packSizeValue: 10 }), cropMultiplier: 1, severityMultiplier: 1, areaText: "1" }));
    assert.equal(over.packs, 2);
  });
  it("more than MAX_PACKS is flagged, never silently capped", () => {
    const p = ok(input({ config: cfg({ baseDoseValue: 1000, maxDoseValue: 1000, packSizeValue: 1 }), cropMultiplier: 1, severityMultiplier: 1, areaText: "1" }));
    assert.equal(p.overPackLimit, true);
    assert.ok(p.packs! > MAX_PACKS);
    assert.equal(p.costMinor, null);
    assert.ok(p.warnings.some((w) => w.code === "many_packs"));
  });
  it("applications are capped at the label's seasonal limit", () => {
    const p = ok(input({ config: cfg({ sprayCount: 6, maxApplicationsPerSeason: 3 }) }));
    assert.equal(p.applications, 3);
    assert.equal(p.applicationsCapped, true);
  });
  it("soil and drip have no tank maths; an unlisted method is refused", () => {
    assert.equal(ok(input({ method: "soil" })).tank, null);
    assert.equal(ok(input({ method: "drip" })).tank, null);
    const r = computeDosePlan(input({ config: cfg({ methods: ["foliar"] }), method: "soil" }));
    assert.deepEqual([r.ok, !r.ok && r.code], [false, "method_unsupported"]);
  });
  it("own water volume changes the mix concentration, not the field total", () => {
    const a = ok(input({ areaText: "1", tankLiters: 20 }));
    const b = ok(input({ areaText: "1", tankLiters: 20, waterLitersPerAcre: 400 }));
    assert.equal(a.total.value, b.total.value);
    assert.equal(qtyText(a.tank!.perTank), "0.45 mL");
    assert.equal(qtyText(b.tank!.perTank), "0.225 mL");
    const bad = computeDosePlan(input({ waterLitersPerAcre: 5 }));
    assert.deepEqual([bad.ok, !bad.ok && bad.code], [false, "invalid_water"]);
  });
  it("cost in integer minor units", () => {
    const p = ok(input({ config: cfg({ baseDoseValue: 600, maxDoseValue: 1000, packSizeValue: 250 }), cropMultiplier: 1, severityMultiplier: 1, areaText: "1", price: 20.05 }));
    assert.equal(p.packs, 3);
    assert.equal(p.costMinor, 6015);
    assert.equal(ok(input()).costMinor, null);
  });
  it("stock shortfall is a warning from real stock only", () => {
    const p = ok(input({ config: cfg({ baseDoseValue: 600, maxDoseValue: 1000 }), cropMultiplier: 1, severityMultiplier: 1, areaText: "1", stock: 2 }));
    assert.ok(p.warnings.some((w) => w.code === "stock_short"));
    assert.ok(!ok(input({ stock: 99 })).warnings.some((w) => w.code === "stock_short"));
  });
});

describe("units display (golden)", () => {
  it("natural metric units", () => {
    assert.equal(qtyText(formatQty(rat(1250), "milliliters")), "1.25 L");
    assert.equal(qtyText(formatQty(rat(2, 5), "kilograms")), "400 g");
    assert.equal(qtyText(formatQty(rat(5, 2), "milliliters")), "2.5 mL");
    assert.equal(qtyText(formatQty(rat(1, 10000), "grams")), "< 0.001 g");
    assert.equal(qtyText(formatQty(rat(0), "liters")), "0 mL");
  });
  it("imperial", () => {
    assert.equal(qtyText(formatQty(rat(1), "liters", "imperial")), "33.8 fl oz");
    assert.equal(qtyText(formatQty(rat(5), "liters", "imperial")), "1.32 gal US");
    assert.equal(qtyText(formatQty(rat(1), "kilograms", "imperial")), "2.2 lb");
    assert.equal(qtyText(formatQty(rat(100), "grams", "imperial")), "3.53 oz");
  });
});

describe("refuses to guess", () => {
  const base = input();
  it("no verification, no source, no label maximum: no dose", () => {
    for (const c of [cfg({ guidanceVerifiedAt: null }), cfg({ guidanceSource: null }), cfg({ guidanceSource: "   " }), cfg({ maxDoseValue: null }), cfg({ maxDoseValue: 0 })]) {
      assert.equal(isGuidanceVerified(c), false);
      const r = computeDosePlan({ ...base, config: c });
      assert.deepEqual([r.ok, !r.ok && r.code, !r.ok && r.message], [false, "unverified", NO_GUIDANCE_MESSAGE]);
    }
  });
  it("bad multipliers or area never produce a number", () => {
    for (const m of [0, -1, NaN, Infinity]) {
      assert.equal(computeDosePlan({ ...base, cropMultiplier: m }).ok, false);
      assert.equal(computeDosePlan({ ...base, severityMultiplier: m }).ok, false);
    }
    for (const a of ["", "0", "-1", "x", "1e3"]) assert.equal(computeDosePlan({ ...base, areaText: a }).ok, false, a);
    assert.equal(computeDosePlan({ ...base, config: cfg({ baseDoseValue: 0 }) }).ok, false);
    assert.equal(computeDosePlan({ ...base, config: cfg({ baseDoseValue: NaN }) }).ok, false);
  });
  it("fuzz: garbage in gives a refusal or a plan with no NaN / undefined / Infinity text", () => {
    const junk = ["", "0", "1", "2,5", "1e5", "9".repeat(20), "-3", "1.2.3", " 7 ", "0.0001", "99999", "NaN"];
    for (let i = 0; i < 1500; i++) {
      const r = computeDosePlan({ ...base, areaText: pick(junk), areaUnit: pick(EXACT_AREA_UNITS), cropMultiplier: pick([0.1, 1, 5, NaN, 0, 2.5]), tankLiters: pick([null, 0, -5, 16, 1e9, NaN]) });
      assert.doesNotMatch(JSON.stringify(r), /NaN|Infinity|undefined/);
    }
  });
});

describe("properties (seeded)", () => {
  it("packs are never short and never more than one too many (BigInt oracle in thousandths of a mL)", () => {
    for (let i = 0; i < 3000; i++) {
      const sizeMilli = BigInt(Math.floor(between(1, 50000))); // pack size in 0.001 mL
      const baseMilli = BigInt(Math.floor(between(1, 100000))); // base dose in 0.001 mL
      const crop = Math.floor(between(10, 500)); // x0.01
      const sev = Math.floor(between(10, 500));
      const acres = Math.floor(between(1, 40)); // whole acres keep the oracle integral
      const p = computeDosePlan(input({
        config: cfg({ baseDoseValue: Number(baseMilli) / 1000, maxDoseValue: 100000, packSizeValue: Number(sizeMilli) / 1000, waterLitersPerAcre: null }),
        cropMultiplier: crop / 100, severityMultiplier: sev / 100, areaText: String(acres), method: "soil",
      })) as DosePlan;
      assert.ok(p.ok);
      if (p.overPackLimit) continue;
      // total in 1e-7 mL: base(1e-3) x crop(1e-2) x sev(1e-2) x acres
      const total = baseMilli * BigInt(crop) * BigInt(sev) * BigInt(acres);
      const size = sizeMilli * 10_000n;
      const packs = BigInt(p.packs!);
      assert.ok(packs * size >= total, "never short");
      assert.ok(packs === 1n || (packs - 1n) * size < total, "not one too many");
    }
  });
  it("tank count is exactly ceil(water / tank) for integer inputs", () => {
    for (let i = 0; i < 2000; i++) {
      const water = Math.floor(between(10, 800));
      const acres = Math.floor(between(1, 200));
      const tank = pick([10, 16, 20, 25, 200, 400]);
      const p = ok(input({ config: cfg({ waterLitersPerAcre: water, maxDoseValue: 100 }), areaText: String(acres), tankLiters: tank }));
      const total = BigInt(water * acres);
      const t = BigInt(tank);
      assert.equal(BigInt(p.tank!.tanks), (total + t - 1n) / t, `${water} L/ac x ${acres} ac / ${tank} L`);
    }
  });
  it("the dose never exceeds the label maximum", () => {
    for (let i = 0; i < 2000; i++) {
      const max = Math.round(between(1000, 20000)) / 1000;
      const p = ok(input({ config: cfg({ baseDoseValue: 0.5, maxDoseValue: max, baseDoseUnit: "grams" }), cropMultiplier: Math.round(between(10, 500)) / 100, severityMultiplier: Math.round(between(10, 500)) / 100, areaText: "1", method: "soil" }));
      const g = p.perAcre.unit === "kg" ? Number(p.perAcre.value) * 1000 : Number(p.perAcre.value);
      assert.ok(g <= max + 0.0051 * Math.max(1, max), `${g} > ${max}`);
    }
  });
  it("a bigger field never needs fewer packs", () => {
    for (let i = 0; i < 500; i++) {
      const a = Math.round(between(1, 2000)) / 100;
      const small = ok(input({ areaText: String(a), method: "soil", config: cfg({ packSizeValue: 3 }) }));
      const large = ok(input({ areaText: String(a * 2), method: "soil", config: cfg({ packSizeValue: 3 }) }));
      assert.ok(large.packs! >= small.packs!);
    }
  });
});

describe("round 2: stage, target, seed treatment", () => {
  const staged = (o: Partial<PlanConfig> = {}) => cfg({ stageMultipliers: [{ name: "Vegetative", multiplier: 1 }, { name: "Flowering", multiplier: 1.2 }], targetMultipliers: [{ name: "Aphids", multiplier: 1 }, { name: "Whitefly", multiplier: 1.2 }], maxDoseValue: 50, ...o });
  it("when the store defined stages or targets, the farmer must choose: no choice, no dose", () => {
    const none = computeDosePlan(input({ config: staged() }));
    assert.deepEqual([none.ok, !none.ok && none.code], [false, "selection_required"]);
    const half = computeDosePlan(input({ config: staged(), stageName: "Flowering" }));
    assert.deepEqual([half.ok, !half.ok && half.code], [false, "selection_required"]);
    const bogus = computeDosePlan(input({ config: staged(), stageName: "Flowering", targetName: "Dragons" }));
    assert.deepEqual([bogus.ok, !bogus.ok && bogus.code], [false, "invalid_input"]);
  });
  it("golden: 2.5 x 1.2 (crop) x 1.5 (severity) x 1.2 (stage) x 1.2 (target) = 6.48 mL per acre", () => {
    const p = ok(input({ config: staged(), stageName: "Flowering", targetName: "Whitefly", areaText: "1" }));
    assert.equal(qtyText(p.perAcre), "6.48 mL");
    assert.equal(p.stage, "Flowering");
    assert.equal(p.target, "Whitefly");
    assert.ok(p.working[0].formula.includes("(Flowering)"));
  });
  it("stage and target multipliers cannot push past the label maximum", () => {
    const p = ok(input({ config: staged({ maxDoseValue: 5 }), stageName: "Flowering", targetName: "Whitefly", areaText: "1" }));
    assert.equal(p.cappedAtLabel, true);
    assert.equal(qtyText(p.perAcre), "5 mL");
  });
  it("seed treatment: label rate per 100 kg x kilograms, exact; needs the rate and a valid weight", () => {
    const seedCfg = cfg({ methods: ["foliar", "seed"], seedDosePer100kg: 200, baseDoseUnit: "milliliters" });
    const p = ok(input({ config: seedCfg, method: "seed", seedKgText: "25" }));
    assert.equal(p.basis, "seed");
    assert.equal(qtyText(p.total), "50 mL");
    assert.equal(qtyText(p.perAcre), "200 mL");
    assert.equal(p.tank, null);
    assert.equal(p.applications, null);
    assert.equal(p.packs, 1);
    assert.equal(ok(input({ config: seedCfg, method: "seed", seedKgText: "0,5" })).total.value, "1");
    for (const bad of ["", "0", "-4", "abc", "1e3", "0.01", "1000001"]) {
      const r = computeDosePlan(input({ config: seedCfg, method: "seed", seedKgText: bad }));
      assert.deepEqual([r.ok, !r.ok && r.code], [false, "invalid_seed"], bad);
    }
    const noRate = computeDosePlan(input({ config: cfg({ methods: ["seed"], seedDosePer100kg: null }), method: "seed", seedKgText: "10" }));
    assert.equal(noRate.ok, false);
    assert.equal(computeDosePlan(input({ method: "seed", seedKgText: "10" })).ok, false, "a config that does not offer seed refuses it");
  });
  it("unverified seed guidance is refused like any other", () => {
    const r = computeDosePlan(input({ config: cfg({ methods: ["seed"], seedDosePer100kg: 5, guidanceVerifiedAt: null }), method: "seed", seedKgText: "10" }));
    assert.deepEqual([r.ok, !r.ok && r.code], [false, "unverified"]);
  });
});

describe("round 2: tank-mix compatibility only reports what the store entered", async () => {
  const { findMixConflicts, MIX_DISCLAIMER } = await import("../../lib/dosage/mix");
  const A = { productId: "a", name: "Alpha", incompatibleProductIds: ["b"] };
  const B = { productId: "b", name: "Beta", incompatibleProductIds: [] as string[] };
  const C = { productId: "c", name: "Gamma", incompatibleProductIds: [] as string[] };
  it("one-sided entries count in both directions; nothing is invented", () => {
    assert.equal(findMixConflicts([A, B]).length, 1);
    assert.equal(findMixConflicts([B, A]).length, 1);
    assert.equal(findMixConflicts([A, C]).length, 0);
    assert.equal(findMixConflicts([B, C]).length, 0);
    assert.equal(findMixConflicts([A]).length, 0);
    assert.equal(findMixConflicts([A, B, C]).length, 1);
  });
  it("the no-conflict wording never says compatible", () => {
    assert.doesNotMatch(MIX_DISCLAIMER, /\bis compatible\b|\bare compatible\b|safe to mix|can be mixed/i);
    assert.match(MIX_DISCLAIMER, /not a guarantee/);
  });
  it("property: conflicts are symmetric and never exceed the pairs the store listed", () => {
    for (let i = 0; i < 500; i++) {
      const n = 2 + Math.floor(rnd() * 3);
      const items = Array.from({ length: n }, (_, k) => ({ productId: `p${k}`, name: `P${k}`, incompatibleProductIds: Array.from({ length: n }, (_, j) => `p${j}`).filter((id, j) => j !== k && rnd() < 0.3) }));
      const listed = new Set<string>();
      for (const it of items) for (const o of it.incompatibleProductIds) listed.add([it.productId, o].sort().join("|"));
      const found = findMixConflicts(items);
      assert.equal(found.length, listed.size);
      assert.equal(findMixConflicts([...items].reverse()).length, found.length);
    }
  });
});

describe("round 2: conversion properties", () => {
  it("n acres == 8n kanal == 160n marla, exactly, for every n (same total and packs)", () => {
    for (let n = 1; n <= 300; n++) {
      const a = ok(input({ areaText: String(n), areaUnit: "acre", method: "soil" }));
      const k = ok(input({ areaText: String(8 * n), areaUnit: "kanal", method: "soil" }));
      const m = ok(input({ areaText: String(160 * n), areaUnit: "marla", method: "soil" }));
      assert.deepEqual([k.total, k.packs, k.acres], [a.total, a.packs, a.acres]);
      assert.deepEqual([m.total, m.packs, m.acres], [a.total, a.packs, a.acres]);
    }
  });
  it("metric and imperial display the same physical amount (within display rounding)", () => {
    for (let i = 0; i < 1000; i++) {
      const ml = Math.floor(between(50, 900000));
      const metric = formatQty(rat(ml), "milliliters", "metric");
      const imperial = formatQty(rat(ml), "milliliters", "imperial");
      const mlOf = (q: { value: string; unit: string }) => Number(q.value) * ({ mL: 1, L: 1000, "fl oz": 29.5735295625, "gal US": 3785.411784 } as Record<string, number>)[q.unit];
      assert.ok(Math.abs(mlOf(metric) - ml) / ml < 0.006, `${ml} metric`);
      assert.ok(Math.abs(mlOf(imperial) - ml) / ml < 0.06, `${ml} imperial`);
    }
  });
  it("grams and kilograms round-trip the same amount", () => {
    for (let i = 0; i < 500; i++) {
      const g = Math.floor(between(1, 5_000_000));
      assert.equal(qtyText(formatQty(rat(g), "grams")), qtyText(formatQty(rat(g, 1000), "kilograms")));
    }
  });
});
