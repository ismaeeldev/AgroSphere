// Content live-audit regressions (group B). Run: npx tsx --env-file=.env.local tests/dashboard/dashboard-content-audit.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1").replace(/%20/g, " ");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");

describe("content audit", () => {
  it("topbar breadcrumb never links the page-less /dashboard/ai group", async () => {
    const { buildDashboardCrumbs } = await import("../../components/dashboard/layout/DashboardBreadcrumb");
    const crumbs = buildDashboardCrumbs("/dashboard/ai/documents", []);
    const ai = crumbs.find((c) => c.label === "AI");
    assert.ok(ai);
    assert.equal(ai.href, undefined);
    assert.equal(crumbs[0].href, "/dashboard");
  });
  it("documents upload zone explains the 100% wait and times out", () => {
    const s = src("components/dashboard/ai/DocumentsClient.tsx");
    assert.match(s, /xhr\.timeout = /);
    assert.match(s, /xhr\.ontimeout/);
    assert.match(s, /Upload complete\. Saving/);
    assert.match(s, /gap-1 py-2/);
  });
  it("dashboard native selects share one chevron rule", () => {
    assert.match(src("app/globals.css"), /body\[data-surface="dashboard"\] select:not\(\[multiple\]\)/);
  });
  it("appearance match-toggle label does not wrap", () => {
    assert.match(src("components/dashboard/settings/AppearanceEditor.tsx"), /whitespace-nowrap text-xs font-normal leading-snug/);
  });
  it("content reorder buttons are 44px touch targets on touch widths", () => {
    const s = src("components/dashboard/settings/ContentEditor.tsx");
    assert.equal((s.match(/flex size-11 items-center justify-center rounded-md/g) ?? []).length, 2);
  });
  it("contrast hint states what the auto button text will be", async () => {
    const { CONTRAST_COPY } = await import("../../lib/theme/contrast");
    assert.match(CONTRAST_COPY["poor-white"], /Buttons will use dark text/);
    assert.match(CONTRAST_COPY["poor-black"], /Buttons will use white text/);
  });
  it("support settings page uses the dashboard PageHeader", () => {
    assert.match(src("app/(dashboard)/dashboard/settings/support/page.tsx"), /<SettingsShell[^>]{0,20}title="Store and support"/);
  });
  it("support ticket crumbs agree between topbar and page", async () => {
    const { buildDashboardCrumbs } = await import("../../components/dashboard/layout/DashboardBreadcrumb");
    const crumbs = buildDashboardCrumbs("/dashboard/support/cmabcdefghijklmnopqrstuv", []);
    assert.equal(crumbs.at(-1)?.label, "Ticket");
    assert.ok(src("app/(dashboard)/dashboard/support/[id]/page.tsx").includes(`backHref="/dashboard/support" backLabel="Contact AgroSphere"`));
  });
  it("deleting a draft case study purges only its own tenant's Cloudinary images", () => {
    const s = src("lib/case-studies/service.ts");
    assert.match(s, /export async function purgeCaseStudyImages/);
    assert.ok(s.includes("m[3] !== tenantId"));
    assert.ok(s.includes("purgeCaseStudyImages(tenantId, urls)"));
  });
  it("purgeCaseStudyImages is a no-op without Cloudinary config", async () => {
    const saved = process.env.CLOUDINARY_API_SECRET;
    delete process.env.CLOUDINARY_API_SECRET;
    const { purgeCaseStudyImages } = await import("../../lib/case-studies/service");
    assert.equal(await purgeCaseStudyImages("t1", ["https://res.cloudinary.com/x/image/upload/v1/agrosphere/t1/a.png"]), 0);
    if (saved !== undefined) process.env.CLOUDINARY_API_SECRET = saved;
  });
  it("dashboard shell is noindex", () => {
    assert.match(src("app/(dashboard)/layout.tsx"), /robots: { index: false, follow: false }/);
  });
});
