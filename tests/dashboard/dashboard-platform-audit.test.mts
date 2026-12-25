// Platform audit (group C): MFA-required copy, dashboard 404 title, server-first lists, staff forgot-password link, sidebar locked list.
// Run: npx tsx --env-file=.env.local tests/dashboard/dashboard-platform-audit.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { join } from "node:path";
const ROOT = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1").replace(/%20/g, " ");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");

describe("platform audit fixes", () => {
  it("MfaRequiredView does not say 'needed / set it up' when MFA is already on", () => {
    const s = src("components/dashboard/account/MfaRequiredView.tsx");
    assert.match(s, /title=\{mfaEnabled \?/);
    assert.match(s, /description=\{mfaEnabled \?/);
  });
  it("dashboard 404 has its own page title", () => {
    assert.match(src("app/(dashboard)/not-found.tsx"), /title: "Page not found \| AgroSphere"/);
  });
  it("agents, staff and audit pages prefetch their first page server-side and the clients seed from it", () => {
    const cases: Array<[string, string, string]> = [
      ["app/(dashboard)/dashboard/agents/page.tsx", "components/dashboard/agents/AgentsListClient.tsx", "/api/dashboard/agents"],
      ["app/(dashboard)/dashboard/staff/page.tsx", "components/dashboard/staff/StaffManagementClient.tsx", "/api/dashboard/staff"],
      ["app/(dashboard)/dashboard/audit/page.tsx", "components/dashboard/audit/AuditLogClient.tsx", "/api/dashboard/audit"],
    ];
    for (const [page, client, api] of cases) {
      assert.ok(src(page).includes(`prefetchList("${api}"`), `${page} prefetches ${api}`);
      assert.match(src(client), /skipFirstFetch/);
      assert.match(src(client), /PrefetchedList/);
    }
  });
  it("dashboard login links to the tenant forgot-password flow, which returns staff to the dashboard sign-in", () => {
    assert.ok(src("app/(dashboard)/dashboard/login/page.tsx").includes('href="/forgot-password?from=dashboard"'));
    assert.ok(src("app/(storefront)/forgot-password/page.tsx").includes("/dashboard/login"));
    assert.match(src("components/storefront/auth/ForgotPasswordForm.tsx"), /signInHref/);
  });
  it("locked-plan list lives inside the scrolling nav (cannot squeeze the main nav)", () => {
    assert.match(src("components/dashboard/layout/DashboardSidebar.tsx"), /footer=\{/);
    assert.match(src("components/dashboard/layout/DashboardSidebarNav.tsx"), /\{footer\}/);
  });
  it("impersonation banner renders as a polite status with remaining time and an End Session button", async () => {
    const { ImpersonationBanner } = await import("../../components/dashboard/layout/ImpersonationBanner");
    const html = renderToString(h(ImpersonationBanner, { tenantName: "Acme", expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(), adminUrl: "http://admin.localhost:3300/super-admin/tenants" })).replace(/<!-- -->/g, "");
    assert.match(html, /role="status"/);
    assert.ok(html.includes("Viewing as Acme (read-only)"));
    assert.match(html, /End Session/);
  });
  it("stale ?edit= on agents explains itself instead of silently doing nothing", () => {
    assert.match(src("components/dashboard/agents/AgentsListClient.tsx"), /could not be found/);
  });
});
