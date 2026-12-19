/* eslint-disable @typescript-eslint/no-explicit-any -- test harness */
// M4 (17.11 server gaps): announcement variant, heading font, atomic page visibility, whole-policies PUT. REAL handlers on THROWAWAY tenants.
// Run: node --env-file=.env.local --import tsx --test --test-force-exit tests/dashboard/m4-announcement-variant-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { actAs, isolated, call, installSessionStub } from "../helpers/r12i.mts";

installSessionStub();
import { createRequire } from "node:module";
const nextCache = createRequire(import.meta.url)("next/cache") as any;
nextCache.revalidateTag = () => {};
nextCache.revalidatePath = () => {};
const H = await import("../helpers/audit-a.mts");
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");

const A = await H.seedTenant("business", [10], [50]);
const mods: Record<string, any> = {
  ann: await import("../../app/api/dashboard/settings/policies/announcement/route"),
  policies: await import("../../app/api/dashboard/settings/policies/route"),
  pages: await import("../../app/api/dashboard/settings/pages/route"),
  preset: await import("../../app/api/dashboard/settings/branding/preset/route"),
  branding: await import("../../app/api/dashboard/settings/branding/route"),
};
const roleName: Record<string, string> = { owner: "tenant_owner", admin: "tenant_admin", fin: "finance_manager", om: "order_manager", pm: "product_manager", cm: "content_manager" };
const go = (role: string, mod: string, method: string, body?: unknown) =>
  isolated(async () => { actAs({ id: (A as any)[role], tenantId: A.T, roles: [roleName[role]] } as any); return call(mods[mod], { method, tenantId: A.T, subdomain: A.sub, body }); });
after(async () => { await H.purgeAll(A.T).catch(() => undefined); await prisma.$disconnect(); });
const row = () => withTenantContext(A.T, (tx) => tx.tenant.findUniqueOrThrow({ where: { id: A.T }, select: { announcementText: true, announcementVariant: true, taxId: true } }));
const annVer = async () => ((await go("owner", "ann", "GET")).json as any).version as string;

describe("announcement variant (PATCH)", () => {
  it("default null; set offer/warning/info; GET returns it; unknown -> 400; clearing text clears the variant", async () => {
    const g0 = (await go("owner", "ann", "GET")).json as any;
    assert.equal(g0.variant, null);
    for (const v of ["offer", "warning", "info"]) {
      const r = await go("owner", "ann", "PATCH", { text: `Sale ${v}`, variant: v, expectedVersion: await annVer() });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      assert.equal(((await go("owner", "ann", "GET")).json as any).variant, v);
      assert.equal((await row()).announcementVariant, v);
    }
    for (const bad of ["danger", 5, ["offer"], "OFFER"]) assert.equal((await go("owner", "ann", "PATCH", { text: "x", variant: bad })).status, 400, String(bad));
    assert.equal((await row()).announcementVariant, "info");
    assert.equal((await go("owner", "ann", "PATCH", { text: null, variant: "offer", expectedVersion: await annVer() })).status, 200);
    assert.equal((await row()).announcementVariant, null);
  });
  it("the variant is in the version hash (variant-only change makes an old token stale)", async () => {
    await go("owner", "ann", "PATCH", { text: "Hello", variant: null });
    const v1 = await annVer();
    assert.equal((await go("admin", "ann", "PATCH", { text: "Hello", variant: "offer", expectedVersion: v1 })).status, 200);
    assert.notEqual(await annVer(), v1);
    assert.equal((await go("owner", "ann", "PATCH", { text: "Hello", variant: null, expectedVersion: v1 })).status, 409);
  });
  it("the DB CHECK refuses an unknown variant", async () => {
    await assert.rejects(() => prisma.$executeRawUnsafe(`UPDATE "Tenant" SET "announcementVariant"='bogus' WHERE id='${A.T}'`));
  });
});

describe("whole-policies PUT", () => {
  const base = async () => { const g = (await go("owner", "policies", "GET")).json as any; const { version, timezone, ...rest } = g; void timezone; return { ...rest, expectedVersion: version }; };
  it("roles: owner/admin 200, content_manager / order_manager 403", async () => {
    for (const r of ["owner", "admin"]) assert.equal((await go(r, "policies", "PUT", await base())).status, 200, r);
    for (const r of ["cm", "om", "pm"]) assert.equal((await go(r, "policies", "PUT", await base())).status, 403, r);
  });
  it("stale expectedVersion -> 409 and nothing saved; unchanged round-trip keeps legal fields", async () => {
    const b1 = await base();
    assert.equal((await go("owner", "policies", "PUT", { ...b1, taxId: "TAX-1" })).status, 200);
    const stale = await go("owner", "policies", "PUT", { ...b1, taxId: "TAX-STALE" });
    assert.equal(stale.status, 409);
    assert.equal((stale.json as any).error ?? (stale.json as any).code, "stale_edit");
    assert.equal((await row()).taxId, "TAX-1");
    const b2 = await base();
    assert.equal((await go("owner", "policies", "PUT", b2)).status, 200);
    assert.equal((await row()).taxId, "TAX-1");
  });
  it("announcement fields: a legacy body WITHOUT announcementVariant keeps the stored variant; sending it changes it; invalid -> 400; text cleared clears it", async () => {
    await go("owner", "ann", "PATCH", { text: "Promo", variant: "offer" });
    const { announcementVariant, ...legacy } = await base(); void announcementVariant;
    assert.equal((await go("owner", "policies", "PUT", { ...legacy, announcementText: "Promo 2" })).status, 200);
    assert.deepEqual([(await row()).announcementText, (await row()).announcementVariant], ["Promo 2", "offer"]);
    assert.equal((await go("owner", "policies", "PUT", { ...(await base()), announcementVariant: "warning" })).status, 200);
    assert.equal((await row()).announcementVariant, "warning");
    assert.equal((await go("owner", "policies", "PUT", { ...(await base()), announcementVariant: "loud" })).status, 400);
    assert.equal((await go("owner", "policies", "PUT", { ...(await base()), announcementText: "" })).status, 200);
    assert.deepEqual([(await row()).announcementText, (await row()).announcementVariant], [null, null]);
  });
  it("PATCH and PUT agree: same text/link/variant produce the same announcement version", async () => {
    await go("owner", "policies", "PUT", { ...(await base()), announcementText: "Same", announcementVariant: "offer", announcementLink: "/products" });
    const v = await annVer();
    await go("owner", "ann", "PATCH", { text: "Same", link: "/products", variant: "offer" });
    assert.equal(await annVer(), v);
  });
});

describe("page visibility atomic stale check", () => {
  it("two concurrent toggles with the same version: exactly one wins, the other is stale (existing row and missing row)", async () => {
    const { setPageVisibility, readPageSettings } = await import("../../lib/cms/page-settings");
    const { StaleEditError } = await import("../../lib/cms/concurrency");
    for (const key of ["about", "case-studies"] as const) {
      if (key === "case-studies") await withTenantContext(A.T, (tx) => tx.pageConfig.deleteMany({ where: { tenantId: A.T, pageKey: key } }));
      else await setPageVisibility(A.T, key, true); // existing row
      const v = (await readPageSettings(A.T, key))!.version;
      const res = await Promise.allSettled([setPageVisibility(A.T, key, false, v), setPageVisibility(A.T, key, false, v), setPageVisibility(A.T, key, true, v)]);
      const ok = res.filter((r) => r.status === "fulfilled").length;
      const stale = res.filter((r) => r.status === "rejected" && (r as any).reason instanceof StaleEditError).length;
      assert.equal(ok, 1, `${key}: ${JSON.stringify(res.map((r) => r.status))}`);
      assert.equal(stale, 2, key);
    }
  });
  it("PUT /settings/pages accepts optional expectedVersion (stale -> 409; absent = last write wins)", async () => {
    assert.equal((await go("owner", "pages", "PUT", { pageKey: "about", isEnabled: true, expectedVersion: "1999-01-01T00:00:00.000Z" })).status, 409);
    assert.equal((await go("owner", "pages", "PUT", { pageKey: "about", isEnabled: true })).status, 200);
    assert.equal((await go("owner", "pages", "PUT", { pageKey: "home", isEnabled: false })).status, 400);
  });
});

describe("font pairs", () => {
  it("parseThemeInput: heading optional, closed list, null clears", async () => {
    const { parseThemeInput } = await import("../../lib/cms/theme-service");
    const ok = { primaryColor: "#1B5E20", secondaryColor: "#4CAF50", accentColor: "#C9A227", fontFamily: "inter" };
    assert.equal((parseThemeInput(ok) as any).theme.headingFontFamily, undefined);
    assert.equal((parseThemeInput({ ...ok, headingFontFamily: "lora" }) as any).theme.headingFontFamily, "lora");
    assert.equal((parseThemeInput({ ...ok, headingFontFamily: null }) as any).theme.headingFontFamily, null);
    assert.equal(parseThemeInput({ ...ok, headingFontFamily: "comic-sans" }).ok, false);
  });
  it("presets store both fonts; single-face pairs leave heading null; branding PUT without the key keeps it", async () => {
    assert.equal((await go("owner", "preset", "POST", { fontPair: "editorial" })).status, 200);
    let t = ((await go("owner", "branding", "GET")).json as any).theme;
    assert.deepEqual([t.fontFamily, t.headingFontFamily], ["inter", "lora"]);
    assert.equal((await go("owner", "branding", "PUT", { primaryColor: "#1B5E20", secondaryColor: "#4CAF50", accentColor: "#C9A227", fontFamily: "inter" })).status, 200);
    t = ((await go("owner", "branding", "GET")).json as any).theme;
    assert.equal(t.headingFontFamily, "lora");
    assert.equal((await go("owner", "preset", "POST", { fontPair: "modern" })).status, 200);
    t = ((await go("owner", "branding", "GET")).json as any).theme;
    assert.deepEqual([t.fontFamily, t.headingFontFamily], ["geist-sans", null]);
  });
  it("storefront CSS: heading rule only when set; null heading is byte-identical", async () => {
    const { buildThemeOverrideCss, DEFAULT_STOREFRONT_THEME } = await import("../../lib/storefront/tenant-theme");
    const th = { ...DEFAULT_STOREFRONT_THEME, hasRow: true, fontFamily: "inter" };
    const fam = "var(--font-inter), system-ui, sans-serif";
    const plain = buildThemeOverrideCss(th, fam)!;
    assert.equal(buildThemeOverrideCss({ ...th, headingFontFamily: null }, fam, null), plain);
    const withH = buildThemeOverrideCss({ ...th, headingFontFamily: "lora" }, fam, "Lora, Georgia, serif")!;
    assert.ok(withH.startsWith(plain) && withH.endsWith("h1,h2,h3,h4,.font-heading{font-family:Lora, Georgia, serif;}"));
  });
});

describe("announcement bar render", () => {
  it("null variant markup has no data-variant and the original classes; each variant has its own icon and tone", async () => {
    const { AnnouncementBar } = await import("../../components/storefront/layout/AnnouncementBar");
    const html = (variant: any, kind: any = "announcement") => renderToStaticMarkup(createElement(AnnouncementBar, { notice: { kind, text: "Hi", link: null, endsAt: null, variant } }));
    const nul = html(null);
    assert.ok(nul.includes('class="site-fixed-top-chrome fixed inset-x-0 z-[45] h-9 bg-primary-glass text-xs font-medium text-white sm:text-[13px]"') && !nul.includes("data-variant"));
    assert.equal(html(undefined), nul);
    assert.ok(html("offer").includes('data-variant="offer"') && html("offer").includes("bg-accent") && html("offer").includes("text-accent-foreground"));
    assert.ok(html("warning").includes("bg-warning") && html("warning").includes("text-warning-foreground"));
    assert.notEqual(html("offer").match(/<svg[^>]*class="([^"]*)"/)?.[1], html("warning").match(/<svg[^>]*class="([^"]*)"/)?.[1]);
    assert.ok(html("offer", "closed").includes("bg-primary-glass"), "closed notice ignores the variant");
  });
});
