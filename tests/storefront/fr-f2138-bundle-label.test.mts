// F-2138 regression: a restricted-use product with no approved label cannot be sold inside a bundle.
// Run: npx tsx tests/storefront/fr-f2138-bundle-label.test.mts
import { readFileSync } from "node:fs";
import { labelAllowsSale } from "../../lib/bundles/server";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

check("general-use product needs no label", labelAllowsSale({ regulatoryClass: "general_use", approvedLabelUrl: null }));
check("restricted product WITHOUT a label is refused (the bug)", !labelAllowsSale({ regulatoryClass: "restricted_use", approvedLabelUrl: null }));
check("restricted product with an empty label is refused", !labelAllowsSale({ regulatoryClass: "restricted_use", approvedLabelUrl: "" }));
check("restricted product with a valid https label is allowed", labelAllowsSale({ regulatoryClass: "restricted_use", approvedLabelUrl: "https://res.cloudinary.com/demo/label.pdf" }));
check("restricted product with a javascript: label is refused", !labelAllowsSale({ regulatoryClass: "restricted_use", approvedLabelUrl: "javascript:alert(1)" }));

const src = readFileSync("lib/bundles/server.ts", "utf8");
check("availability uses the label rule", src.includes("isActive: i.product.isActive && labelAllowsSale(i.product)"));
check("bundle creation uses the label rule", src.includes("cannot be sold in a bundle"));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");
