// Marketing pricing accuracy (no DB, no network). The public /pricing page must advertise exactly what billing seeds and enforces:
// plan prices, which tier introduces each feature, staff-seat and storage limits, and the Stripe-fee wording.
// Run: npx tsx tests/marketing/marketing-pricing-accuracy.test.mts
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "..", "..");
const imp = (rel: string) => import(pathToFileURL(path.join(root, rel)).href);
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => (c ? pass++ : fails.push(m));

const plans = await imp("lib/plans.ts");
const live = await imp("lib/billing/live-plans.ts");
const sql = readFileSync(path.join(root, "prisma/migrations/20261104100000_billing_subscriptions_13_1/migration.sql"), "utf8");
const TIERS = ["startup", "standard", "business"] as const;

// 1. Prices: Plan seed rows == plans.ts summaries
const seedPrices: Record<string, number> = {};
for (const m of sql.matchAll(/\('plan_\w+','(\w+)',([\d.]+),CURRENT_TIMESTAMP\)/g)) seedPrices[m[1]] = Number(m[2]);
for (const p of plans.getPlanSummary()) {
  ok(seedPrices[p.tier] === p.price, `price drift for ${p.tier}: seed ${seedPrices[p.tier]} vs plans.ts ${p.price}`);
  ok(p.priceLabel === `$${p.price}/mo`, `priceLabel for ${p.tier} does not match its price`);
}

// 2. Feature introduction tier: seeded FeatureFlag matrix == PLAN_FEATURES
const intro: Record<string, string> = {};
for (const m of sql.matchAll(/\('([a-z-]+)','(startup|standard|business)'\)/g)) intro[m[1]] = m[2];
const rows = plans.getPlanFeatureRows("business") as { key: string; introducedAt: string }[];
for (const r of rows.filter((x) => x.key !== "staff-seats" && x.key !== "storage")) {
  ok(intro[r.key] === r.introducedAt, `feature ${r.key}: seed introduces at ${intro[r.key]}, pricing page says ${r.introducedAt}`);
}

// 3. Limits: seeded numeric rows == overlay of nothing (static) AND overlay of the seed rows
const seedLimit: Record<string, number | null> = {};
for (const m of sql.matchAll(/\('ff_(\w+?)_(staff-seats|storage-gb)','\w+','[a-z-]+',true,(\d+|NULL),CURRENT_TIMESTAMP\)/g)) seedLimit[`${m[1]}:${m[2]}`] = m[3] === "NULL" ? null : Number(m[3]);
const flags = Object.entries(seedLimit).map(([k, v]) => {
  const [tier, featureKey] = k.split(":");
  return { tier, featureKey, enabled: true, numericLimit: v };
});
const fromSeed = live.overlayTierFeatures(flags);
const fromStatic = live.overlayTierFeatures([]);
for (const t of TIERS) {
  ok(fromSeed[t].staffSeats === fromStatic[t].staffSeats, `${t} staff seats: seed says "${fromSeed[t].staffSeats}", static plans.ts says "${fromStatic[t].staffSeats}"`);
  ok(fromSeed[t].storage === fromStatic[t].storage, `${t} storage: seed says "${fromSeed[t].storage}", static plans.ts says "${fromStatic[t].storage}"`);
}
ok(Object.keys(seedLimit).length === 6, `expected 6 seeded limit rows, parsed ${Object.keys(seedLimit).length}`);

// 4. Overlay honours an admin edit (the page follows the live matrix, not a stale copy)
const edited = live.overlayTierFeatures([{ tier: "standard", featureKey: "ai-chatbot", enabled: true, numericLimit: null }, { tier: "business", featureKey: "advanced-analytics", enabled: false, numericLimit: null }]);
ok(edited.standard.enabled.has("ai-chatbot"), "overlay ignored an enabled flag");
ok(!edited.business.enabled.has("advanced-analytics"), "overlay ignored a disabled flag");

// 5. Fee wording: no commission, Stripe fee passed through at cost (docs/STRIPE-FEE-PASSTHROUGH.md)
const pricing = readFileSync(path.join(root, "app/(marketing)/pricing/page.tsx"), "utf8");
const faq = readFileSync(path.join(root, "lib/marketing-faq.ts"), "utf8");
for (const [name, src] of [["pricing page", pricing], ["faq", faq]] as const) {
  ok(/no commission/i.test(src), `${name}: missing "no commission"`);
  ok(/at cost/i.test(src), `${name}: missing "at cost"`);
  ok(!/platform fee|application fee|\d+(\.\d+)?% commission/i.test(src), `${name}: mentions a platform fee`);
}

if (fails.length) {
  console.error(`FAIL ${fails.length}\n- ${fails.join("\n- ")}`);
  process.exit(1);
}
console.log(`marketing-pricing-accuracy: ${pass} checks passed`);
