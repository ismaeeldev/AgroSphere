// SF-A (dashboard -> own storefront) regressions. Run: npx tsx --env-file=.env.local tests/dashboard/dashboard-sfa-storefront.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1").replace(/%20/g, " ");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
const CLOUD = process.env.CLOUDINARY_CLOUD_NAME ?? "democloud";
const own = (t: string) => `https://res.cloudinary.com/${CLOUD}/image/upload/v1/agrosphere/${t}/cms/a.png`;

describe("SF-A: tenant-owned image URLs only", () => {
  it("branding logo/favicon reject a foreign host and another tenant's asset when the tenant is known", async () => {
    const { parseThemeInput } = await import("../../lib/cms/theme-service");
    const base = { primaryColor: "#112233", secondaryColor: "#445566", accentColor: "#778899", fontFamily: "geist-sans" };
    assert.equal(parseThemeInput({ ...base, logoUrl: "https://evil.example/x.png" }, "t1").ok, false);
    assert.equal(parseThemeInput({ ...base, logoUrl: own("t2") }, "t1").ok, false);
    assert.equal(parseThemeInput({ ...base, logoUrl: own("t1"), faviconUrl: own("t1") }, "t1").ok, true);
  });
  it("SEO og image and section images follow the same rule; bundled /paths stay valid for sections", async () => {
    const { parseSeoInput } = await import("../../lib/cms/theme-service");
    const { parseSectionInput, getSectionSpec, SECTION_INVENTORY } = await import("../../lib/cms/shared");
    assert.equal(parseSeoInput({ ogImage: "http://evil.example/x.png" }, "t1").ok, false);
    assert.equal(parseSeoInput({ ogImage: own("t1") }, "t1").ok, true);
    const spec = getSectionSpec("home", "hero")!;
    assert.ok(SECTION_INVENTORY && spec);
    const mk = (imageUrl: string) => parseSectionInput(spec, { headline: "H", imageUrl, fields: {}, lists: {} }, ["leaf"], "t1");
    assert.equal(mk("https://evil.example/x.png").ok, false);
    assert.equal(mk("/hero_image.png").ok, true);
    assert.equal(mk(own("t1")).ok, true);
  });
  it("the three CMS routes pass the tenant id to their parsers", () => {
    assert.match(src("app/api/dashboard/settings/branding/route.ts"), /parseThemeInput\(body, guard\.tenantId\)/);
    assert.match(src("app/api/dashboard/settings/seo/route.ts"), /parseSeoInput\(body, guard\.tenantId\)/);
    assert.match(src("app/api/dashboard/settings/content/section/route.ts"), /SECTION_ICON_NAMES, guard\.tenantId\)/);
  });
});

describe("SF-A: storefront metadata", () => {
  it("layout sets a per-tenant metadataBase + default openGraph; home has a canonical", () => {
    const l = src("app/(storefront)/layout.tsx");
    assert.match(l, /metadataBase = new URL\(`\$\{protocol\}:\/\/\$\{resolved\.subdomain\}\.\$\{ROOT_DOMAIN\}`\)/);
    assert.match(l, /siteName: tenantName/);
    assert.match(src("app/(storefront)/(home)/page.tsx"), /alternates: \{ canonical: "\/" \}/);
  });
  it("case-study detail sets its own openGraph + canonical (does not inherit the list page's SEO preview)", () => {
    const s = src("app/(storefront)/case-studies/[id]/page.tsx");
    assert.match(s, /openGraph: \{ title: study\.title/);
    assert.match(s, /canonical: `\/case-studies\/\$\{study\.id\}`/);
  });
  it("renaming a tenant (super admin) expires the storefront chrome cache tag", () => {
    assert.match(src("app/api/super-admin/tenants/[id]/update/route.ts"), /revalidateTag\(storefrontChromeCacheTag\(tenantId\)/);
  });
});
