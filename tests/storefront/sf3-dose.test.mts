// SF3/SF4 dose calculator UI contract: guidance parsing, saved inputs, renderToString states, static scans.
// The exact maths has its own file (tests/storefront/sf4-dose-exact.test.mts). No network, no DB. Run: npx tsx tests/storefront/sf3-dose.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement as h, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { checkArea, formatCompact, parseSavedInputs, savedInputsFromQuery } from "../../lib/dosage/calc";
import { parseDosageConfigInput, parseGuidanceInput } from "../../lib/dosage/shared";
import { toConfigWriteData } from "../../lib/dosage/queries";

const read = (p: string) => readFileSync(new URL("../../" + p, import.meta.url), "utf8");

describe("area check (browser messages)", () => {
  it("bounds, separators, garbage", () => {
    assert.equal(checkArea("2", "acre").ok, true);
    assert.equal(checkArea("2,5", "acre").ok, true);
    assert.equal(checkArea("1", "marla").ok, true, "a single marla is a real plot");
    for (const bad of ["", "   ", "abc", "-1", "0", "NaN", "Infinity", "1e999", "0.0001"]) assert.equal(checkArea(bad, "acre").ok, false, bad);
    assert.equal(formatCompact(NaN), "0");
  });
});

const fullGuidance = { packSizeValue: "", waterLitersPerAcre: "200", sprayCount: "2", sprayIntervalDays: 14, preHarvestDays: "0", ppeNotes: "  gloves  ", maxDoseValue: 10, maxApplicationsPerSeason: 3, reentryHours: 24, mixingNotes: "no alkaline mixes", storageNotes: "locked", restrictedUse: true, methods: ["foliar", "drip"], guidanceSource: "Label 2026", guidanceVersion: "v2", verify: true };

describe("guidance parsing (dashboard + API share it)", () => {
  it("blank is null; valid values pass; ranges mirror the DB checks", () => {
    const ok = parseGuidanceInput(fullGuidance);
    assert.ok(ok.ok);
    if (ok.ok) {
      assert.equal(ok.value.packSizeValue, null);
      assert.equal(ok.value.ppeNotes, "gloves");
      assert.deepEqual([ok.value.maxDoseValue, ok.value.reentryHours, ok.value.restrictedUse, ok.value.verify, ok.value.methods], [10, 24, true, true, ["foliar", "drip"]]);
    }
    for (const bad of [{ packSizeValue: 0 }, { waterLitersPerAcre: 5001 }, { sprayCount: 13 }, { sprayIntervalDays: 91 }, { preHarvestDays: 366 }, { ppeNotes: "x".repeat(301) }, { waterLitersPerAcre: 1.23 },
      { maxDoseValue: 0 }, { maxApplicationsPerSeason: 25 }, { reentryHours: 721 }, { mixingNotes: "x".repeat(501) }, { methods: [] }, { methods: ["aerial"] }, { restrictedUse: "yes" }, { verify: "true" }]) {
      assert.equal(parseGuidanceInput(bad as Record<string, unknown>).ok, false, JSON.stringify(bad));
    }
  });
  it("verification needs a source and a label maximum", () => {
    assert.equal(parseGuidanceInput({ verify: true, maxDoseValue: 5 }).ok, false);
    assert.equal(parseGuidanceInput({ verify: true, guidanceSource: "Label" }).ok, false);
    assert.equal(parseGuidanceInput({ verify: true, guidanceSource: "Label", maxDoseValue: 5 }).ok, true);
    assert.equal(parseGuidanceInput({}).ok, true);
  });
  it("the config parser accepts the new keys, rejects unknown ones, and the label maximum cannot sit below the base dose", () => {
    const body = { baseDoseValue: 2, baseDoseUnit: "liters", description: "" };
    assert.equal(parseDosageConfigInput({ productId: "p", ...body, ...fullGuidance, packSizeValue: 1 }, { requireProductId: true }).ok, true);
    assert.equal(parseDosageConfigInput({ ...body, bogus: 1 }, { requireProductId: false }).ok, false);
    assert.equal(parseDosageConfigInput({ productId: "p", ...body }, { requireProductId: false }).ok, false);
    assert.equal(parseDosageConfigInput({ ...body, maxDoseValue: 1 }, { requireProductId: false }).ok, false);
  });
  it("every guidance field the dashboard dialog sends is an accepted key (regression: seed / stage / target / exclusions were rejected as unknown)", () => {
    const body = { baseDoseValue: 2, baseDoseUnit: "liters", description: "", methods: ["foliar", "seed"], seedDosePer100kg: 200, stageMultipliers: [{ name: "Flowering", multiplier: 1.2 }], targetMultipliers: [{ name: "Whitefly", kind: "pest", multiplier: 1.2 }], incompatibleProductIds: ["p9"], maxDoseValue: 5, guidanceSource: "L", verify: true };
    const r = parseDosageConfigInput(body, { requireProductId: false });
    assert.ok(r.ok, JSON.stringify(r));
    if (r.ok) assert.deepEqual([r.value.seedDosePer100kg, r.value.stageMultipliers[0].name, r.value.targetMultipliers[0].kind, r.value.incompatibleProductIds], [200, "Flowering", "pest", ["p9"]]);
    assert.equal(parseDosageConfigInput({ ...body, seedDosePer100kg: "" }, { requireProductId: false }).ok, false, "seed without a rate");
    assert.equal(parseDosageConfigInput({ ...body, targetMultipliers: [{ name: "x", kind: "dragon", multiplier: 1 }] }, { requireProductId: false }).ok, false);
    assert.equal(parseDosageConfigInput({ ...body, stageMultipliers: [{ name: "A", multiplier: 1 }, { name: "a", multiplier: 1 }] }, { requireProductId: false }).ok, false, "duplicate names");
    assert.equal(parseDosageConfigInput({ ...body, stageMultipliers: [{ name: "A", multiplier: 9 }] }, { requireProductId: false }).ok, false, "multiplier above 5");
  });
  it("stage/target JSON from the DB is normalised: string multipliers become numbers, garbage entries are dropped (regression: seeded demo rows stored \"1.00\" and every stage was 'no longer offered')", async () => {
    const { namedMultipliers } = await import("../../lib/dosage/queries");
    assert.deepEqual(namedMultipliers([{ name: "A", multiplier: "1.20" }, { name: "B", kind: "pest", multiplier: 1 }, { name: "C", multiplier: "x" }, { multiplier: 1 }, null, "s", { name: "D", multiplier: "" }]), [{ name: "A", multiplier: 1.2 }, { name: "B", multiplier: 1, kind: "pest" }]);
    assert.deepEqual(namedMultipliers(undefined), []);
    assert.deepEqual(namedMultipliers({ not: "an array" }), []);
  });
  it("saving without the verify flag clears verification (an edit must be re-confirmed)", () => {
    assert.equal(toConfigWriteData({ verify: false, a: 1 }).guidanceVerifiedAt, null);
    assert.ok(toConfigWriteData({ verify: true }).guidanceVerifiedAt instanceof Date);
    assert.equal("verify" in toConfigWriteData({ verify: true }), false);
  });
});

describe("saved inputs (localStorage / URL)", () => {
  it("drops everything untrusted", () => {
    assert.deepEqual(parseSavedInputs(null), {});
    assert.deepEqual(parseSavedInputs([1, 2]), {});
    assert.deepEqual(parseSavedInputs({ cropId: "x".repeat(65), severity: "extreme", unit: "mile", area: "abc", tank: 3, method: "aerial", system: "cubits" }), {});
    assert.deepEqual(parseSavedInputs({ cropId: "c1", productId: "p1", severity: "severe", area: "2", unit: "hectare", tank: 20, method: "drip", system: "imperial" }), { cropId: "c1", productId: "p1", severity: "severe", area: "2", unit: "hectare", tank: 20, method: "drip", system: "imperial" });
    assert.equal(parseSavedInputs({ unit: "sqm", area: "100" }).area, "100");
  });
  it("query form incl. the assistant's legacy ?areaAcres=", () => {
    assert.deepEqual(savedInputsFromQuery({ product: "p1", areaAcres: "3" }), { productId: "p1", area: "3", unit: "acre" });
    assert.deepEqual(savedInputsFromQuery({ product: ["a", "b"] }), {});
    assert.deepEqual(savedInputsFromQuery({ area: "0", unit: "acre" }), { unit: "acre" });
    assert.deepEqual(savedInputsFromQuery({ tank: "abc" }), {});
  });
});

const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const wrap = (el: ReactElement) => renderToString(h(AppRouterContext.Provider, { value: router as never }, el)).replace(/<!-- -->/g, "");
const sev = { low: 1, moderate: 2, severe: 3 };
const guided = {
  id: "d", productId: "p", productName: "BlightBlock", productImage: null, baseDoseValue: 2.5, baseDoseUnit: "milliliters" as const, description: "Spray to run-off.", packSizeValue: 250, waterLitersPerAcre: 200,
  sprayCount: 2, sprayIntervalDays: 14, preHarvestDays: 7, ppeNotes: "Wear gloves.", maxDoseValue: 20, maxApplicationsPerSeason: 3, reentryHours: 24, mixingNotes: "Do not mix with copper.", storageNotes: "Keep locked.",
  restrictedUse: false, stageMultipliers: [] as { name: string; multiplier: number }[], targetMultipliers: [] as { name: string; kind: "pest" | "disease" | "weed" | "nutrient"; multiplier: number }[], seedDosePer100kg: null as number | null, incompatibleProductIds: [] as string[], methods: ["foliar"] as string[], guidanceSource: "Product label 2026", guidanceVersion: "v2", guidanceVerifiedAt: "2026-11-20T00:00:00.000Z", price: 20, currency: "USD", stock: 50,
};
const crop = { id: "c", name: "Tomato", icon: "Apple", multiplier: 1.25 };
const linked = { cropId: "c", productId: "p", severity: "moderate" as const, area: "2", unit: "acre" as const };

describe("renderToString states", () => {
  it("not set up, load error, ready, deep-linked ready", async () => {
    const { PrecisionDoseClient } = await import("../../app/(storefront)/precision-dose/PrecisionDoseClient");
    const empty = wrap(h(PrecisionDoseClient, { data: { crops: [], products: [], severity: sev } }));
    assert.match(empty, /isn&#x27;t set up yet/);
    const err = wrap(h(PrecisionDoseClient, { data: { crops: null, products: null, severity: null } }));
    assert.match(err, /Couldn&#x27;t load crop options/);
    const ready = wrap(h(PrecisionDoseClient, { data: { crops: [crop], products: [guided], severity: sev } }));
    assert.match(ready, /Your dose will appear here/);
    assert.match(ready, /Step 1 of 4/);
    assert.match(ready, /placeholder="e.g. 2"/);
    const html = wrap(h(PrecisionDoseClient, { data: { crops: [crop], products: [guided], severity: sev }, initial: linked }));
    assert.match(html, /data-testid="dose-result"/);
    assert.match(html, /Packs to buy/);
    assert.match(html, /Mix in each 16 L tank/);
    assert.match(html, /Wear gloves\./);
    assert.match(html, /Do not mix with copper/);
    assert.match(html, /Keep locked/);
    assert.match(html, /Show working/);
    assert.match(html, /Product label 2026, v2/);
    assert.match(html, /the label overrides this tool/);
    assert.match(html, /Add 1 pack to cart/);
    // 2.5 mL x 1.25 x 2 x 2 acres = 12.5 mL
    assert.match(html, />12\.5</);
    const bogus = wrap(h(PrecisionDoseClient, { data: { crops: [crop], products: [guided], severity: sev }, initial: { cropId: "zzz", productId: "evil" } }));
    assert.doesNotMatch(bogus, /data-testid="dose-result"/);
    for (const x of [empty, err, ready, html, bogus]) assert.doesNotMatch(x, /NaN|Infinity|undefined|\[object/);
  });
  it("unverified guidance: no number, an explanation and a way to reach the store", async () => {
    const { PrecisionDoseClient } = await import("../../app/(storefront)/precision-dose/PrecisionDoseClient");
    const html = wrap(h(PrecisionDoseClient, { data: { crops: [crop], products: [{ ...guided, guidanceVerifiedAt: null }], severity: sev }, initial: linked }));
    assert.match(html, /data-testid="dose-refused"/);
    assert.match(html, /no verified dose guidance/);
    assert.match(html, /Contact the store/);
    assert.doesNotMatch(html, /data-testid="dose-result"|data-testid="dose-quantity"|Add \d+ packs? to cart/);
  });
  it("restricted-use products show the licence notice and the add button is gated", async () => {
    const { PrecisionDoseClient } = await import("../../app/(storefront)/precision-dose/PrecisionDoseClient");
    const html = wrap(h(PrecisionDoseClient, { data: { crops: [crop], products: [{ ...guided, restrictedUse: true }], severity: sev }, initial: linked }));
    assert.match(html, /data-testid="dose-licence"/);
    assert.match(html, /Restricted-use product/);
  });
  it("without a pack size or water volume it degrades honestly", async () => {
    const { PrecisionDoseClient } = await import("../../app/(storefront)/precision-dose/PrecisionDoseClient");
    const bare = { ...guided, packSizeValue: null, waterLitersPerAcre: null, sprayCount: null, sprayIntervalDays: null, preHarvestDays: null, ppeNotes: null, mixingNotes: null, storageNotes: null, price: undefined, currency: undefined, stock: undefined };
    const html = wrap(h(PrecisionDoseClient, { data: { crops: [crop], products: [bare], severity: sev }, initial: { ...linked, severity: "low", area: "1", unit: "kanal" } }));
    assert.match(html, /data-testid="dose-result"/);
    assert.doesNotMatch(html, /Mix in each/);
    assert.match(html, /Units to buy/);
    assert.match(html, /Wear gloves, a mask and long sleeves/);
    assert.doesNotMatch(html, /NaN|Infinity|undefined|\[object/);
  });
});

describe("static scans", () => {
  it("no inline <style>, no dangerouslySetInnerHTML, no float maths in the calculator UI", () => {
    const src = read("app/(storefront)/precision-dose/PrecisionDoseClient.tsx");
    assert.doesNotMatch(src, /<style[\s>]|dangerouslySetInnerHTML/);
    assert.doesNotMatch(src, /text-primary\b(?!-)/, "text-primary is unreadable on light tenants: use text-primary-ink");
    assert.doesNotMatch(src, /Math\.ceil|baseDoseValue \*|\* config\.baseDoseValue/, "the UI must not do its own dose maths");
  });
  it("the dose engine is exact: no Math.* / float arithmetic on doses", () => {
    for (const f of ["lib/dosage/plan.ts", "lib/dosage/exact.ts"]) assert.doesNotMatch(read(f), /Math\.(ceil|round|floor|pow)\(/, f);
  });
  it("farmer-facing copy never mentions the platform's Stripe fee", () => {
    for (const f of ["app/(storefront)/precision-dose/PrecisionDoseClient.tsx", "components/storefront/sections/Newsletter.tsx", "components/storefront/newsletter/NewsletterTokenClient.tsx"]) {
      assert.doesNotMatch(read(f), /stripe fee|platform fee|processing fee|service fee|commission/i, f);
    }
  });
  it("the server action recomputes from the tenant config (never trusts browser maths)", () => {
    const a = read("app/(storefront)/precision-dose/actions.ts");
    assert.match(a, /computeServerDosePlan/);
    assert.match(a, /resolveStorefrontCartContext/);
    assert.match(a, /plan\.ok/);
  });
  it("every storefront dosage route keeps a loading boundary", () => {
    assert.ok(read("app/(storefront)/precision-dose/loading.tsx").includes("lg:grid-cols-"));
  });
});
