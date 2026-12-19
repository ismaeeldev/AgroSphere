// SF4 round 2 UI contract: stage / target, seed treatment, tank mix, the phone bottom sheet, and regression checks for the D routes
// (bundles, case studies, our-story, newsletter token page, diagnose). No network, no DB. Run: npx tsx tests/storefront/sf4-dose-ui.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement as h, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";

const read = (p: string) => readFileSync(new URL("../../" + p, import.meta.url), "utf8");
const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const wrap = (el: ReactElement) => renderToString(h(AppRouterContext.Provider, { value: router as never }, el)).replace(/<!-- -->/g, "");
const sev = { low: 1, moderate: 2, severe: 3 };
type Kind = "pest" | "disease" | "weed" | "nutrient";
const guided = {
  id: "d", productId: "p", productName: "BlightBlock", productImage: null, baseDoseValue: 2.5, baseDoseUnit: "milliliters" as const, description: "", packSizeValue: 250, waterLitersPerAcre: 200,
  sprayCount: 2, sprayIntervalDays: 14, preHarvestDays: 7, ppeNotes: "Wear gloves.", maxDoseValue: 50, maxApplicationsPerSeason: 3, reentryHours: 24, mixingNotes: null as string | null, storageNotes: null as string | null,
  restrictedUse: false, stageMultipliers: [] as { name: string; multiplier: number }[], targetMultipliers: [] as { name: string; kind: Kind; multiplier: number }[], seedDosePer100kg: null as number | null,
  incompatibleProductIds: [] as string[], methods: ["foliar"] as string[], guidanceSource: "Sample", guidanceVersion: "v1", guidanceVerifiedAt: "2026-11-20T00:00:00.000Z", price: 20, currency: "USD", stock: 50,
};
const crop = { id: "c", name: "Tomato", icon: "Apple", multiplier: 1.25 };
const linked = { cropId: "c", productId: "p", severity: "moderate" as const, area: "2", unit: "acre" as const };
const second = { ...guided, id: "d2", productId: "p2", productName: "MildewMaster", baseDoseValue: 1, packSizeValue: 100 };

describe("stage / target, seed treatment, tank mix, bottom sheet", () => {
  it("stage and target lists make the farmer choose before any dose appears", async () => {
    const { PrecisionDoseClient } = await import("../../app/(storefront)/precision-dose/PrecisionDoseClient");
    const cfg = { ...guided, stageMultipliers: [{ name: "Flowering", multiplier: 1.2 }], targetMultipliers: [{ name: "Whitefly", kind: "pest" as Kind, multiplier: 1.2 }] };
    const data = { crops: [crop], products: [cfg], severity: sev };
    const open = wrap(h(PrecisionDoseClient, { data, initial: linked }));
    assert.match(open, /data-testid="dose-needs-choice"/);
    assert.match(open, /Choose the growth stage to see the dose/);
    assert.match(open, /Growth stage/);
    assert.match(open, /What are you treating\?/);
    const picked = wrap(h(PrecisionDoseClient, { data, initial: { ...linked, stage: "Flowering", target: "Whitefly" } }));
    assert.match(picked, /data-testid="dose-result"/);
    const forged = wrap(h(PrecisionDoseClient, { data, initial: { ...linked, stage: "Dragons", target: "Whitefly" } }));
    assert.match(forged, /data-testid="dose-needs-choice"/, "a stage the store does not offer is ignored");
  });
  it("seed treatment asks for kilograms of seed, not an area", async () => {
    const { PrecisionDoseClient } = await import("../../app/(storefront)/precision-dose/PrecisionDoseClient");
    const cfg = { ...guided, methods: ["foliar", "seed"], seedDosePer100kg: 200 };
    const html = wrap(h(PrecisionDoseClient, { data: { crops: [crop], products: [cfg], severity: sev }, initial: { cropId: "c", productId: "p", severity: "low" as const, method: "seed" as const, seedKg: "25" } }));
    assert.match(html, /Weight of seed to treat/);
    assert.match(html, /Per 100 kg of seed/);
    assert.match(html, /25 kg of seed/);
    assert.doesNotMatch(html, /Mix in each/);
  });
  it("tank mix is offered, nothing is mixed until chosen, and the wording never claims compatibility", async () => {
    const { PrecisionDoseClient } = await import("../../app/(storefront)/precision-dose/PrecisionDoseClient");
    const html = wrap(h(PrecisionDoseClient, { data: { crops: [crop], products: [{ ...guided, incompatibleProductIds: ["p2"] }, second], severity: sev }, initial: linked }));
    assert.match(html, /Spray another product in the same tank/);
    assert.doesNotMatch(html, /data-testid="dose-mix"/);
    assert.doesNotMatch(html, /safe to mix|are compatible|is compatible/i);
  });
  it("the result is a phone bottom sheet: peek button, aria-expanded, transform-only, Esc and focus trap", async () => {
    const { PrecisionDoseClient } = await import("../../app/(storefront)/precision-dose/PrecisionDoseClient");
    const html = wrap(h(PrecisionDoseClient, { data: { crops: [crop], products: [guided], severity: sev }, initial: linked }));
    assert.match(html, /aria-expanded="false" aria-controls="[^"]*-sheet"/);
    assert.match(html, /max-lg:fixed/);
    assert.match(html, /max-lg:translate-y-\[calc\(100%-4\.75rem\)\]/);
    const src = read("app/(storefront)/precision-dose/PrecisionDoseClient.tsx");
    for (const needle of ['e.key === "Escape"', 'e.key !== "Tab"', "aria-modal", "inert", "overflow = \"hidden\""]) assert.ok(src.includes(needle), needle);
    assert.doesNotMatch(src, /max-lg:transition-\[(top|height|bottom)/);
  });
  it("a product restricted by its own regulatory class also shows the licence notice", async () => {
    const { PrecisionDoseClient } = await import("../../app/(storefront)/precision-dose/PrecisionDoseClient");
    const html = wrap(h(PrecisionDoseClient, { data: { crops: [crop], products: [{ ...guided, regulatoryRestricted: true }], severity: sev }, initial: linked }));
    assert.match(html, /data-testid="dose-licence"/);
  });
});

describe("regression: bundles, case studies, our-story, newsletter, diagnose", () => {
  it("bundle card shows what is inside at a glance (no accordion that mounts/unmounts) and keeps one stretched link", () => {
    const src = read("components/storefront/bundles/BundleCard.tsx");
    assert.doesNotMatch(src, /useState|\{open && \(/);
    assert.match(src, /after:absolute after:inset-0/);
  });
  it("no 100vh in the D routes", () => {
    for (const f of ["app/(storefront)/bundles/(list)/loading.tsx", "app/(storefront)/case-studies/(list)/page.tsx", "app/(storefront)/our-story/page.tsx", "app/(storefront)/diagnose/loading.tsx", "components/storefront/nearby-help/NearbyHelpClient.tsx"]) {
      assert.doesNotMatch(read(f), /min-h-screen|h-screen|100vh/, f);
    }
  });
  it("case cards and team photos use decorative alt (the heading names the link)", () => {
    assert.doesNotMatch(read("components/storefront/case-studies/CaseCard.tsx"), /alt=\{`/);
    assert.doesNotMatch(read("app/(storefront)/our-story/page.tsx"), /Photo of/);
  });
  it("newsletter token page offers a retry after a network failure", () => {
    assert.match(read("components/storefront/newsletter/NewsletterTokenClient.tsx"), /reason === "network" \? <button type="button" onClick=\{post\}/);
  });
  it("dose detail rows are a list, not a malformed <dl> (axe definition-list / dlitem), and the case card link is named by its heading only", () => {
    const dose = read("app/(storefront)/precision-dose/PrecisionDoseClient.tsx");
    assert.doesNotMatch(dose, /<dl[\s>]|<dt[\s>]|<dd[\s>]/);
    const card = read("components/storefront/case-studies/CaseCard.tsx");
    assert.match(card, /aria-labelledby=\{`case-\$\{study\.id\}-title`\}/);
    assert.match(card, /aria-hidden="true" className="absolute bottom-2 left-2/);
  });
  it("the result panel reserves its variable parts (no shift while the area is typed): hero note slot, pack text slot, last-tank row always present, warnings last, fixed desktop height", async () => {
    const dose = read("app/(storefront)/precision-dose/PrecisionDoseClient.tsx");
    assert.match(dose, /data-testid="dose-hero-note"/);
    assert.match(dose, /min-h-10/);
    // the add-to-cart block never changes height with the numbers: four fixed lines, a fixed stock-status slot, a fixed-height button
    assert.match(dose, /h-\[4\.5rem\] text-xs text-muted-foreground" data-testid="dose-pack-lines"/);
    assert.equal((dose.match(/block h-\[1\.125rem\]/g) ?? []).length, 4);
    assert.match(dose, /mt-2 h-5 text-sm text-warning-ink" data-testid="dose-stock-slot"/);
    assert.match(dose, /inline-flex h-14 w-full items-center justify-start gap-2 rounded-xl bg-primary/);
    assert.doesNotMatch(dose, /\{lowStock !== null && <p role="status"/, "a conditionally mounted stock line shifts the button");
    assert.match(dose, /"Full tank"/);
    assert.match(dose, /order-last flex items-start gap-2 rounded-xl border border-warning/);
    assert.match(dose, /hasResult && "lg:h-\[calc\(100svh-8rem\)\]"/);
    const { PrecisionDoseClient } = await import("../../app/(storefront)/precision-dose/PrecisionDoseClient");
    const html = wrap(h(PrecisionDoseClient, { data: { crops: [crop], products: [guided], severity: sev }, initial: { ...linked, area: "0.08" } }));
    assert.match(html, /Last tank/);
    assert.match(html, /Full tank/);
    const partial = wrap(h(PrecisionDoseClient, { data: { crops: [crop], products: [guided], severity: sev }, initial: { ...linked, area: "1" } }));
    assert.match(partial, /Last tank \(/);
  });
  it("the result is announced by ONE short status line, not by re-reading the whole panel; detail rows and the headline slot are fixed-height", async () => {
    const dose = read("app/(storefront)/precision-dose/PrecisionDoseClient.tsx");
    assert.match(dose, /data-testid="dose-announce"/);
    assert.doesNotMatch(dose, /aria-live="polite" aria-atomic="false"/);
    assert.match(dose, /flex h-\[4\.25rem\] items-center gap-3 overflow-hidden rounded-xl border/);
    assert.match(dose, /line-clamp-2 h-10 text-sm text-white/);
    assert.match(dose, /h-\[3\.75rem\] items-baseline gap-2 overflow-hidden whitespace-nowrap/);
  });
  it("the pack text block has a fixed flex width (its content width used to move the stepper) and the unit toggle keeps 44px targets at 320", () => {
    const dose = read("app/(storefront)/precision-dose/PrecisionDoseClient.tsx");
    assert.match(dose, /<div className="min-w-0 flex-1">\s*<p className="text-sm font-semibold">\{plan\.packs \? "Packs to buy"/);
    assert.match(dose, /grid grid-cols-3 gap-1 rounded-xl bg-muted p-1 min-\[400px\]:grid-cols-5/);
  });
  it("measured layout movers are pinned: unit label slot, left-aligned cart button, placeholder min height", () => {
    const dose = read("app/(storefront)/precision-dose/PrecisionDoseClient.tsx");
    assert.match(dose, /inline-block min-w-\[4\.5ch\] text-right text-5xl/);
    assert.match(dose, /mt-3 inline-flex h-14 w-full items-center justify-start gap-2/);
    assert.match(dose, /lg:min-h-\[36rem\]/);
  });
  it("each result state is a keyed section, so switching state mounts fresh nodes instead of moving the old ones (the 0.0138 DIV shift)", () => {
    const dose = read("app/(storefront)/precision-dose/PrecisionDoseClient.tsx");
    for (const k of ["needs-choice", "refused", "result", "placeholder"]) assert.ok(dose.includes(`<section key="${k}"`), k);
  });
  it("crops show their own icon by name (coffee, cotton, maize no longer all a sprout)", () => {
    assert.match(read("app/(storefront)/precision-dose/PrecisionDoseClient.tsx"), /CROP_NAME_ICONS/);
  });
  it("result panel puts the cart action first and never shows a leftover of 0", () => {
    const dose = read("app/(storefront)/precision-dose/PrecisionDoseClient.tsx");
    assert.match(dose, /-order-2 rounded-2xl border bg-background p-4 print:hidden/);
    assert.match(dose, /plan\.leftover\.value !== "0"/);
    assert.match(dose, /Adding to cart\.\.\./);
  });
  it("diagnose reserves the same height in the skeleton, the placeholder and the idle zone plus its error line", () => {
    assert.match(read("components/storefront/diagnose/DiagnoseClient.tsx"), /mb-7 h-\[22rem\]/);
    assert.match(read("app/(storefront)/diagnose/loading.tsx"), /mb-7 h-\[22rem\]/);
  });
});
