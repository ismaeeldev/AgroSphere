// F-2770 regression: a store's dealer licence number is shown in the storefront footer (the storefront chrome loads it
// and the footer renders the line). Registration number and tax ID are not shown yet (see the register entry).
// Run: npx tsx tests/storefront/fr-f2770-store-licence-footer.test.mts
import { readFileSync } from "node:fs";
import { dealerLicenceLine } from "../../lib/store-policies/dealer-licence";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const line = dealerLicenceLine({ no: "PD-2041", issuer: "Pesticide Board", expiry: "2030-06-30" });
check("licence line carries the number, issuer and expiry", !!line && line.includes("PD-2041") && line.includes("Pesticide Board") && line.includes("2030-06-30"));
check("no licence number means no line", dealerLicenceLine({ no: "  ", issuer: null, expiry: null }) === null);

const footer = readFileSync("components/storefront/layout/StorefrontFooter.tsx", "utf8");
check("footer renders the licence line", footer.includes('data-testid="footer-dealer-licence"') && footer.includes("{dealerLicence}"));

const layout = readFileSync("app/(storefront)/layout.tsx", "utf8");
check("storefront layout passes the licence to the footer", /<StorefrontFooter[\s\S]*?dealerLicence=\{chrome\.dealerLicence\}/.test(layout));

const chrome = readFileSync("lib/storefront/chrome-data.ts", "utf8");
check("chrome data loads the licence fields from the tenant", chrome.includes("dealerLicenceNo: true") && chrome.includes("dealerLicenceExpiry: true"));

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("F-2770 checks passed");
