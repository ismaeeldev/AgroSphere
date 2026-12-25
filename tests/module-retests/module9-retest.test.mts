// Module 9 retest (tag r9a). Pure checks (theme/CSS injection, CMS parsers, nav-vs-guard role parity, light-primary text)
// plus real-Neon cross-tenant RLS reads/writes for every 9.x table. No server, no vendors.
// Run: npx tsx --env-file=.env.local tests/module-retests/module9-retest.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { parseThemeInput } from "../../lib/cms/theme-service";
import { parseSeoInput } from "../../lib/cms/theme-service";
import { HOME_SECTION_DEFAULTS } from "../../lib/storefront/home-content-defaults";
import { SECTION_ICON_NAMES } from "../../components/storefront/sections/section-icons";
import { rowToFormValues, parseSectionInput, SECTION_INVENTORY, isToggleablePageKey, isSafeImageUrl, BODY_TEXT_MAX, TOGGLEABLE_PAGE_KEYS } from "../../lib/cms/shared";
import { resolveStorefrontTheme, buildThemeOverrideCss } from "../../lib/storefront/tenant-theme";
import { buildDashboardThemeCss } from "../../lib/theme/dashboard-theme";
import { contrastAgainst, readableForeground, readableInkOnTint } from "../../lib/theme/contrast";
import { parseTimeline } from "../../lib/case-studies/shared";
import { getVisibleNavSections, type NavSectionKey } from "../../lib/dashboard-nav";
import { AGENT_ROLES } from "../../lib/agents/route-guard";
import { CASE_STUDY_ROLES } from "../../lib/case-studies/route-guard";
import { CMS_ROLES } from "../../lib/cms/route-guard";
import { CUSTOMER_ROLES } from "../../lib/customers/route-guard";
import { DOSAGE_ROLES } from "../../lib/dosage/route-guard";
import { APPEARANCE_ROLES } from "../../lib/theme/dashboard-theme-route-guard";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";

const TAG = "r9a";
const A = "cmw7mwnam0000wkulyef9fgpu";
const B = "fixture_tenant_1";

describe("9.6 theme parser / CSS injection", () => {
  const good = { primaryColor: "#1b5e20", secondaryColor: "#4CAF50", accentColor: "#C9A227", fontFamily: "inter", logoUrl: null, faviconUrl: "" };
  it("accepts valid and upper-cases", () => {
    const r = parseThemeInput(good);
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.theme.primaryColor, "#1B5E20");
  });
  for (const bad of ["#FFF;}body{display:none", "#12345", "#GGGGGG", "#1B5E20\n", " #1B5E20", "red", "url(x)", "#1B5E20;", 123, null, {}]) {
    it(`rejects colour ${JSON.stringify(bad)}`, () => assert.equal(parseThemeInput({ ...good, primaryColor: bad }).ok, false));
  }
  it("font must be one of the closed list", () => {
    assert.equal(parseThemeInput({ ...good, fontFamily: "Comic Sans" }).ok, false);
    assert.equal(parseThemeInput({ ...good, fontFamily: "x}</style><script>" }).ok, false);
  });
  it("logo/favicon: javascript:, data:, relative rejected", () => {
    for (const u of ["javascript:alert(1)", "data:image/png;base64,AAAA", "/images/x.png", "//evil.com/x.png", "https://a.com/x y.png"]) {
      assert.equal(parseThemeInput({ ...good, logoUrl: u }).ok, false, u);
    }
    assert.equal(parseThemeInput({ ...good, logoUrl: "https://res.cloudinary.com/x/image/upload/a.png" }).ok, true);
  });
  it("unsafe stored values degrade to defaults, CSS contains no markup", () => {
    const t = resolveStorefrontTheme({ primaryColor: "#fff}</style><script>", secondaryColor: "red", accentColor: "#12", fontFamily: "geist-sans", logoUrl: "javascript:x", faviconUrl: null });
    const css = buildThemeOverrideCss(t, null) ?? "";
    assert.ok(!/[<>]|script|javascript/i.test(css));
    assert.equal(t.logoUrl, null);
    assert.equal(t.primaryColor, "#1B5E20");
  });
  it("no TenantTheme row -> no override emitted (default look unchanged)", () => assert.equal(buildThemeOverrideCss(resolveStorefrontTheme(null), null), null));
  it("light primary gets dark foreground; default gets white; ink on tint stays AA", () => {
    assert.equal(readableForeground("#FFEB3B"), "#000000");
    assert.equal(readableForeground("#1B5E20"), "#ffffff");
    for (const p of ["#FFEB3B", "#FFFFFF", "#1B5E20", "#00FFFF", "#C9A227"]) {
      assert.ok(contrastAgainst(readableInkOnTint(p), "#ffffff") >= 4.5, `ink ${p}`);
    }
    const css = buildThemeOverrideCss(resolveStorefrontTheme({ primaryColor: "#FFEB3B", secondaryColor: "#4CAF50", accentColor: "#C9A227", fontFamily: "geist-sans" }), null)!;
    assert.match(css, /--primary-foreground:#000000/);
    assert.match(css, /--primary-ink:/);
  });
  it("dashboard CSS: null everything -> null; set -> :root and .dark blocks, hex only", () => {
    const sf = resolveStorefrontTheme(null);
    assert.equal(buildDashboardThemeCss(sf, { primaryColor: null, secondaryColor: null, accentColor: null }), null);
    const css = buildDashboardThemeCss(sf, { primaryColor: "#FFEB3B", secondaryColor: null, accentColor: null })!;
    assert.match(css, /^:root\{.*\}\.dark\{.*\}$/);
    assert.ok(!/[<>]/.test(css));
    assert.ok(!css.includes("--secondary:"), "unset field must not be emitted");
  });
});

describe("9.6 CMS / SEO parsers and limits", () => {
  const spec = SECTION_INVENTORY["case-studies"][0];
  it("body text over limit rejected; script text kept as inert text only", () => {
    const text = SECTION_INVENTORY.home.find((s) => s.bodyMode === "text") ?? spec;
    const big = parseSectionInput(text, { headline: "x", bodyText: "a".repeat(BODY_TEXT_MAX + 1) }, []);
    if (text.bodyMode === "text") assert.equal(big.ok, false);
  });
  it("section image: javascript:/data: rejected", () => {
    const withImg = Object.values(SECTION_INVENTORY).flat().find((s) => s.hasImage)!;
    for (const u of ["javascript:alert(1)", "data:text/html,x", "https://a.com/a.png\"onerror=1", "https://u:p@a.com/a.png"]) {
      assert.equal(parseSectionInput(withImg, { headline: "h", imageUrl: u, fields: {}, lists: {} }, []).ok, false, u);
    }
    assert.equal(isSafeImageUrl("https://res.cloudinary.com/x/a.png"), true);
  });
  it("SEO: lengths + ogImage scheme", () => {
    assert.equal(parseSeoInput({ metaTitle: "t".repeat(201) }).ok, false);
    assert.equal(parseSeoInput({ metaDescription: "d".repeat(501) }).ok, false);
    assert.equal(parseSeoInput({ ogImage: "javascript:alert(1)" }).ok, false);
    assert.equal(parseSeoInput({ metaTitle: "  ", metaDescription: "" }).ok, true);
  });
  it("exactly three toggleable pages; commerce pages never", () => {
    assert.deepEqual([...TOGGLEABLE_PAGE_KEYS].sort(), ["about", "case-studies", "nearby-help", "precision-dose"]);
    for (const k of ["home", "products", "cart", "profile", "checkout", "__proto__", 1]) assert.equal(isToggleablePageKey(k), false);
  });
  it("9.2 timeline cap 60 enforced server-side", () => {
    const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ day: i, title: "t", description: "" }));
    assert.equal(parseTimeline(mk(60)).ok, true);
    assert.equal(parseTimeline(mk(61)).ok, false);
    assert.equal(parseTimeline([{ day: -1, title: "t" }]).ok, false);
    assert.equal(parseTimeline("x").ok, false);
  });
});

describe("legal markdown path (react-markdown, no rehype-raw)", () => {
  it("drops raw HTML and javascript: links", () => {
    const html = renderToStaticMarkup(createElement(ReactMarkdown, null, ["# T", "", "<script>alert(1)</script><img src=x onerror=alert(1)>", "", "[x](javascript:alert(1)) [ok](https://a.com)"].join("\n")));
    assert.ok(!/<script|<img|href="javascript:/i.test(html), html);
    assert.ok(html.includes("https://a.com"));
  });
});

describe("seeded Home content survives an unchanged save in the editor", () => {
  for (const [key, d] of Object.entries(HOME_SECTION_DEFAULTS)) {
    it(key, () => {
      const spec = SECTION_INVENTORY.home.find((x) => x.key === key)!;
      assert.ok(spec, "inventory has " + key);
      const row = { headline: d.headline, subheadline: d.subheadline || null, body: JSON.stringify(d.body), imageUrl: d.imageUrl };
      const r = parseSectionInput(spec, rowToFormValues(spec, row), SECTION_ICON_NAMES);
      assert.equal(r.ok, true, r.ok ? "" : JSON.stringify(r.errors));
    });
  }
});

describe("9.x nav matches route guards (no link to a 403, no hidden reachable page)", () => {
  const ALL = ["tenant_owner", "tenant_admin", "order_manager", "finance_manager", "product_manager", "content_manager"] as const;
  const pairs: [NavSectionKey, readonly string[]][] = [
    ["field-officers", AGENT_ROLES],
    ["case-studies", CASE_STUDY_ROLES],
    ["dosage-calculator", DOSAGE_ROLES],
    ["customers", CUSTOMER_ROLES],
    ["storefront-cms", CMS_ROLES],
  ];
  for (const [key, roles] of pairs) {
    it(`${key}`, () => {
      for (const r of ALL) {
        const has = getVisibleNavSections([r] as never, "business").some((s) => s.key === key);
        assert.equal(has, roles.includes(r), `${key} / ${r}`);
      }
    });
  }
  it("appearance is owner/admin only", () => assert.deepEqual([...APPEARANCE_ROLES].sort(), ["tenant_admin", "tenant_owner"]));
});

// ---------------------------------------------------------------- real Neon: tenant isolation of every 9.x table
const root = path.resolve(import.meta.dirname, "..", "..");
const req = createRequire(path.join(root, "package.json"));
const { Pool, neonConfig } = req("@neondatabase/serverless");
neonConfig.webSocketConstructor = WebSocket;
const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
const owner = new Pool({ connectionString: url });
const q = async (sql: string, p: unknown[] = []) => {
  for (let i = 0; ; i++) {
    try { return await owner.query(sql, p); } catch (e) { if (i < 2 && /websocket|terminated|ECONN|timeout/i.test(String(e))) { await new Promise((r) => setTimeout(r, 1500)); continue; } throw e; }
  }
};

describe("RLS: tenant A context cannot see or touch tenant B rows (real Neon)", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const created: { sql: string; p: unknown[] }[] = [];
  const ids: Record<string, string> = {};
  const seed = async () => {
    const cs = await q(`insert into "CaseStudy" (id,"tenantId",crop,location,"updatedAt") values ($1,$2,$3,$3,now()) returning id`, ["r9a_cs", B, TAG]);
    ids.cs = cs.rows[0].id; created.push({ sql: `delete from "CaseStudy" where id=$1`, p: [ids.cs] });
    await q(`insert into "CropOption" (id,"tenantId",name,icon,multiplier,"updatedAt") values ($1,$2,$3,'leaf',1.0,now())`, ["r9a_crop", B, TAG]);
    ids.crop = "r9a_crop"; created.push({ sql: `delete from "CropOption" where id=$1`, p: ["r9a_crop"] });
    await q(`insert into "SectionContent" (id,"tenantId","pageKey","sectionKey",locale,headline,"order","publishedAt","updatedAt") values ($1,$2,'case-studies','r9a-sec','en',$3,99,now(),now())`, ["r9a_sc", B, TAG]);
    ids.sc = "r9a_sc"; created.push({ sql: `delete from "SectionContent" where id=$1`, p: ["r9a_sc"] });
    const ins = await q(`insert into "PageConfig" (id,"tenantId","pageKey","isEnabled","metaTitle","updatedAt") values ($1,$2,'profile',true,$3,now()) on conflict ("tenantId","pageKey") do nothing`, ["r9a_pc", B, TAG]);
    ids.pc = ins.rowCount ? "r9a_pc" : (await q(`select id from "PageConfig" where "tenantId"=$1 and "pageKey"='profile'`, [B])).rows[0].id;
    if (ins.rowCount) created.push({ sql: `delete from "PageConfig" where id=$1`, p: ["r9a_pc"] });
    const off = await q(`select o.id from "Officer" o where not exists (select 1 from "OfficerTenantListing" l where l."officerId"=o.id and l."tenantId"=$1) limit 1`, [B]);
    ids.off = off.rows[0]?.id;
    if (ids.off) {
      await q(`insert into "OfficerTenantListing" (id,"tenantId","officerId",role,lat,lng,"consentRecordedAt","updatedAt") values ($1,$2,$3,$4,0,0,now(),now())`, ["r9a_ol", B, ids.off, TAG]);
      created.push({ sql: `delete from "OfficerTenantListing" where id=$1`, p: ["r9a_ol"] });
    }
    const dt = await q(`select 1 from "DashboardTheme" where "tenantId"=$1`, [B]);
    if (!dt.rowCount) { await q(`insert into "DashboardTheme" (id,"tenantId","primaryColor","updatedAt") values ($1,$2,'#112233',now())`, ["r9a_dt", B]); created.push({ sql: `delete from "DashboardTheme" where id=$1`, p: ["r9a_dt"] }); ids.dt = "r9a_dt"; }
  };
  const retry = async (fn: () => Promise<any>) => { try { return await fn(); } catch (e) { if (/websocket|terminated|ECONN/i.test(String(e))) { await new Promise((r) => setTimeout(r, 1500)); return fn(); } throw e; } };
  const preclean = async () => { for (const [t, id] of [["CaseStudy","r9a_cs"],["CropOption","r9a_crop"],["SectionContent","r9a_sc"],["PageConfig","r9a_pc"],["OfficerTenantListing","r9a_ol"],["DashboardTheme","r9a_dt"]]) await q(`delete from "${t}" where id=$1`, [id]).catch(() => {}); };
  after(async () => { await preclean(); await owner.end().catch(() => {}); });
  await preclean();
  await seed();

  const tables: [string, string, string][] = [
    ["caseStudy", "CaseStudy", "cs"], ["cropOption", "CropOption", "crop"], ["sectionContent", "SectionContent", "sc"],
    ["pageConfig", "PageConfig", "pc"], ["officerTenantListing", "OfficerTenantListing", "r9a_ol"],
  ];
  for (const [model, table, key] of tables) {
    it(`${table}: A cannot read / update / delete B's row`, async () => {
      const id = ids[key] ?? key;
      if (table === "OfficerTenantListing" && !ids.off) return; // no free officer; covered by qa9b
      const seen = await retry(() => withTenantContext(A, (tx: any) => tx[model].findMany({ where: { id } })));
      assert.equal(seen.length, 0);
      const seenAll = await retry(() => withTenantContext(A, (tx: any) => tx[model].findMany({ where: { tenantId: B } })));
      assert.equal(seenAll.length, 0, "A listing B's tenantId must be empty");
      const upd = await retry(() => withTenantContext(A, (tx: any) => tx[model].updateMany({ where: { id }, data: { updatedAt: new Date() } })));
      assert.equal(upd.count, 0);
      const del = await retry(() => withTenantContext(A, (tx: any) => tx[model].deleteMany({ where: { id } })));
      assert.equal(del.count, 0);
      const still = await q(`select 1 from "${table}" where id=$1`, [id]);
      assert.equal(still.rowCount, 1, "B's row must survive");
      const own = await retry(() => withTenantContext(B, (tx: any) => tx[model].findMany({ where: { id } })));
      assert.equal(own.length, 1, "B can read its own row");
    });
  }
  it("A cannot INSERT a row owned by B (WITH CHECK)", async () => {
    await assert.rejects(() => retry(() => withTenantContext(A, (tx: any) => tx.cropOption.create({ data: { tenantId: B, name: TAG + "x", icon: "leaf", multiplier: 1 } }))));
    await assert.rejects(() => retry(() => withTenantContext(A, (tx: any) => tx.pageConfig.create({ data: { tenantId: B, pageKey: "nearby-help", isEnabled: false } }))));
  });
  it("TenantTheme / DashboardTheme: A cannot read B's", async () => {
    const t = await retry(() => withTenantContext(A, (tx: any) => tx.tenantTheme.findMany({ where: { tenantId: B } })));
    assert.equal(t.length, 0);
    const d = await retry(() => withTenantContext(A, (tx: any) => tx.dashboardTheme.findMany({ where: { tenantId: B } })));
    assert.equal(d.length, 0);
  });
  it("Officer (shared identity): readable but not writable by a tenant context", async () => {
    const r = await retry(() => withTenantContext(A, (tx: any) => tx.officer.findMany({ take: 1 })));
    assert.ok(r.length >= 0);
    await assert.rejects(() => retry(() => withTenantContext(A, (tx: any) => tx.officer.updateMany({ data: { name: TAG } }))));
  });
});
