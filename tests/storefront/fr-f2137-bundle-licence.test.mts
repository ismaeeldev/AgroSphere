// F-2137 regression: a restricted product inside a bundle makes the order licence-gated.
// Run: npx tsx tests/storefront/fr-f2137-bundle-licence.test.mts
import { readFileSync } from "node:fs";
import { applicatorRequiredProductIdsWithBundles } from "../../lib/checkout/cart";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const loose = (id: string, restricted: boolean) => ({ productId: id, requiresApplicatorCredential: restricted }) as never;
const bundle = (items: [string, boolean][]) => ({ constituents: items.map(([productId, requiresApplicatorCredential]) => ({ productId, requiresApplicatorCredential })) });

check("no restricted items anywhere -> no licence needed", applicatorRequiredProductIdsWithBundles([loose("a", false)], [bundle([["b", false]])]).length === 0);
check("restricted loose product is still gated", applicatorRequiredProductIdsWithBundles([loose("a", true)], []).join() === "a");
check("restricted product ONLY inside a bundle is gated (the bug)", applicatorRequiredProductIdsWithBundles([], [bundle([["x", true], ["y", false]])]).join() === "x");
check("same product loose and in a bundle is listed once", applicatorRequiredProductIdsWithBundles([loose("x", true)], [bundle([["x", true]])]).length === 1);
check("several bundles combine", applicatorRequiredProductIdsWithBundles([], [bundle([["p", true]]), bundle([["q", true]])]).length === 2);

const route = readFileSync("app/api/storefront/checkout/create-session/route.ts", "utf8");
check("checkout route uses the bundle-aware check", /applicatorRequiredProductIdsWithBundles\(cart\.lines, bundleLines\)/.test(route));

const view = readFileSync("components/storefront/checkout/CheckoutView.tsx", "utf8");
const page = readFileSync("app/(storefront)/checkout/page.tsx", "utf8");
check("checkout view shows the licence field for bundle-restricted products", view.includes("|| bundleRestrictedNames.length > 0"));
check("checkout page passes the restricted bundle product names", page.includes("bundleRestrictedNames={"));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");
