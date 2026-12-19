// D-18 regression: the tenant edit form must be able to confirm an over-quota downgrade (API 409 downgrade_over_quota ->
// acknowledgeOverQuota). Static. Run: npx tsx tests/superadmin/superadmin-d-downgrade.test.mts
import fs from "node:fs";
const ui = fs.readFileSync("components/platform/tenants/TenantEditCard.tsx", "utf8");
const api = fs.readFileSync("app/api/super-admin/tenants/[id]/update/route.ts", "utf8");
let failed = 0;
const ok = (c: boolean, m: string) => { if (!c) { failed++; console.error("FAIL", m); } else console.log("ok  ", m); };
ok(api.includes("acknowledgeOverQuota"), "API supports acknowledgeOverQuota");
ok(ui.includes("acknowledgeOverQuota = true") || ui.includes("body.acknowledgeOverQuota = true"), "UI sends acknowledgeOverQuota after the operator confirms");
ok(ui.includes('"downgrade_over_quota"'), "UI handles the 409 downgrade_over_quota response");
ok(/overQuota !== null && !ackOverQuota/.test(ui), "Save stays disabled until the checkbox is ticked");
process.exit(failed ? 1 : 0);
