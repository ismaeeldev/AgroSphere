// Audit B decision note (docs/SUPERADMIN-AUDIT-lifecycle-billing.md): platform subscription billing is USD only and has no platform tax.
// This pins it: a price change always sends currency "usd" with integer minor units, and a tenant's defaultCurrency never reaches platform billing.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-b-platform-currency.test.mts
import fs from "node:fs";
import { updateSubscriptionPrice } from "../../lib/billing/stripe-subscription";

let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };
const calls: { params: { items: { price_data: { currency: string; unit_amount: number } }[]; tax_behavior?: unknown; automatic_tax?: unknown } }[] = [];
const stripe = {
  subscriptions: {
    retrieve: async () => ({ items: { data: [{ id: "si_1", price: { id: "price_old", unit_amount: 2500, product: "prod_1" } }] } }),
    update: async (_id: string, params: never) => { calls.push({ params }); return {}; },
  },
} as never;
await updateSubscriptionPrice(stripe, "sub_1", 4999, "standard", "upgrade");
const pd = calls[0].params.items[0].price_data;
check("price change is always USD", pd.currency === "usd");
check("amount is an integer in minor units", Number.isInteger(pd.unit_amount) && pd.unit_amount === 4999);
check("no platform tax is configured on the subscription update", calls[0].params.automatic_tax === undefined && calls[0].params.tax_behavior === undefined);
for (const f of ["lib/billing/stripe-subscription.ts", "lib/billing/plan-change.ts", "lib/billing/price-reconcile.ts"]) {
  const src = fs.readFileSync(f, "utf8");
  check(`${f} does not read the tenant's defaultCurrency`, !/defaultCurrency/.test(src));
}
const sub = fs.readFileSync("lib/billing/stripe-subscription.ts", "utf8");
check("subscription creation is USD too", (sub.match(/currency: "usd"/g) ?? []).length >= 2, String((sub.match(/currency: "usd"/g) ?? []).length));
if (failed) { console.error(`${failed} FAILED`); process.exit(1); }
console.log("all passed");
