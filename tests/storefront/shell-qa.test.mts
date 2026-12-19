// Shell live-QA regression guards (static, no browser/DB). Run: npx tsx tests/storefront/shell-qa.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

describe("shell QA fixes", () => {
  it("workspace header never prints the full host (it truncated next to the plan chip)", () => {
    assert.doesNotMatch(src("components/dashboard/layout/DashboardSidebar.tsx").split("sh-sub")[1].split("</span>\n            </span>")[0], /\{host/);
    assert.doesNotMatch(src("components/dashboard/layout/DashboardMobileNav.tsx").split('className="sh-sub"')[1].split("</div>")[0], /\{host/);
  });
  it("both mobile drawers wrap Tab inside the drawer (focus leaked to the page behind)", () => {
    const f = src("components/shell/sidebar-frame.tsx");
    assert.match(f, /export function trapTabKey/);
    for (const p of ["components/dashboard/layout/DashboardMobileNav.tsx", "components/platform/layout/PlatformMobileNav.tsx"]) assert.match(src(p), /onKeyDown=\{trapTabKey\}/);
  });
  it("short phones: nav and footer scroll together in the drawer", () => {
    assert.match(src("components/shell/shell.css"), /@media \(max-height: 44rem\)[\s\S]*\.sh-drawer > nav \{ flex: none; overflow: visible; \}/);
  });
  it("shell re-renders its server tree when the tab returns after 90s (stale count badges and bell)", () => {
    const f = src("components/shell/sidebar-frame.tsx");
    assert.match(f, /visibilitychange/);
    assert.match(f, /90_000/);
    assert.match(f, /router\.refresh\(\)/);
  });
  it("impersonation: banner truncates a long tenant name and the tenant drawer sits below the fixed banner", () => {
    assert.ok(src("components/dashboard/layout/ImpersonationBanner.tsx").includes(`className="truncate sm:max-w-[40rem]" title=`));
    assert.ok(src("components/dashboard/layout/DashboardMobileNav.tsx").includes(`top: "var(--imp-banner-h, 0px)"`));
  });
  it("forced colours: active pill and badges keep a visible border", () => {
    assert.ok(src("components/shell/shell.css").includes("@media (forced-colors: active)"));
  });
});
