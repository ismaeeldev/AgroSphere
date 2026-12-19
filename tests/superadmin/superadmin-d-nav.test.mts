// D-01 regression: the sidebar settings children and the in-page SettingsNav must list the same destinations,
// and every destination must have a real page. Static (no server). Run: npx tsx tests/superadmin/superadmin-d-nav.test.mts
import fs from "node:fs";
import path from "node:path";
import { PLATFORM_SETTINGS_CHILDREN, PLATFORM_BREADCRUMB_LABELS } from "../../components/platform/layout/platform-nav";
import { SETTINGS_ITEMS } from "../../components/platform/settings/SettingsNav";

let failed = 0;
const ok = (c: boolean, m: string) => { if (!c) { failed++; console.error("FAIL", m); } else console.log("ok  ", m); };

const child = new Set(PLATFORM_SETTINGS_CHILDREN.map((c) => c.href));
ok(child.has("/super-admin/settings/features"), "sidebar lists Feature flags");
ok(child.has("/super-admin/settings/billing"), "sidebar lists Billing settings");
for (const i of SETTINGS_ITEMS) if (i.href !== "/super-admin/settings") ok(child.has(i.href), `SettingsNav item ${i.href} is in sidebar`);
for (const h of child) {
  const page = path.join("app/(platform)", h, "page.tsx");
  ok(fs.existsSync(page), `page exists for ${h}`);
}
ok(PLATFORM_BREADCRUMB_LABELS.features === "Feature flags", "breadcrumb label for features");
const gallery = fs.readFileSync("app/(platform)/super-admin/dev-gallery/page.tsx", "utf8");
ok(/NODE_ENV === "production"\) notFound\(\)/.test(gallery), "dev gallery 404s in production");
ok(fs.existsSync("app/(platform)/super-admin/[...slug]/page.tsx"), "unknown /super-admin/* URLs render the platform 404 inside the shell (D-17)");
ok(!fs.readFileSync("components/platform/layout/PlatformNavList.tsx", "utf8").includes("owner`"), "owner-only nav links keep their visible text as accessible name (D-13)");
process.exit(failed ? 1 : 0);
