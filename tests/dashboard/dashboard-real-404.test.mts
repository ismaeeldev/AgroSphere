// Real-404 routing table must mirror the dashboard folder tree (so a new page is never answered 404 by the segment layout).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DETAIL_READ_ROLES, KNOWN_DASHBOARD_ROUTES, detailId, matchDashboardRoute } from "../../lib/dashboard/known-routes";

const root = path.resolve(import.meta.dirname, "..", "..", "app", "(dashboard)", "dashboard");
const found: string[] = [];
(function walk(dir: string, rel: string) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) walk(path.join(dir, e.name), rel + "/" + decodeURIComponent(e.name));
    else if (e.name === "page.tsx" && !rel.includes("[...")) found.push("/dashboard" + rel);
  }
})(root, "");
let pass = 0;
const t = (name: string, fn: () => void) => { fn(); pass++; console.log("ok  " + name); };
t("routes table equals folder tree", () => {
  assert.deepEqual([...KNOWN_DASHBOARD_ROUTES].sort(), found.sort());
});
t("known and unknown paths", () => {
  assert.equal(matchDashboardRoute("/dashboard"), "/dashboard");
  assert.equal(matchDashboardRoute("/dashboard/orders/abc"), "/dashboard/orders/[id]");
  assert.equal(matchDashboardRoute("/dashboard/orders/new"), "/dashboard/orders/new");
  assert.equal(matchDashboardRoute("/dashboard/orders/export"), "/dashboard/orders/export");
  assert.equal(matchDashboardRoute("/dashboard/products/x/edit"), "/dashboard/products/[id]/edit");
  assert.equal(matchDashboardRoute("/dashboard/products/x/edit/"), "/dashboard/products/[id]/edit");
  assert.equal(matchDashboardRoute("/dashboard/nope"), null);
  assert.equal(matchDashboardRoute("/dashboard/orders/a/b"), null);
  assert.equal(matchDashboardRoute("/dashboard/products/x"), null);
});
t("detail roles cover exactly the [id] pages that 404", () => {
  assert.deepEqual(Object.keys(DETAIL_READ_ROLES).sort(), ["/dashboard/bundles/[id]/edit", "/dashboard/case-studies/[id]/edit", "/dashboard/customers/[id]", "/dashboard/orders/[id]", "/dashboard/products/[id]/edit", "/dashboard/support/[id]"]);
  assert.equal(detailId("/dashboard/support/abc"), "abc");
  assert.equal(detailId("/dashboard/products/a%20b/edit"), "a b");
});
console.log(`${pass}/3 passed`);
