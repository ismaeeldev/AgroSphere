// SF3 About page: CMS inventory + validation (image kind, tenant-only photos), safe Markdown (XSS), content resolution, nav/proxy/gating
// scans, and a small real-Neon check (tenant isolation, PageConfig "about" may be switched off). Tag sf3a, throwaway tenants purged.
// Run: npx tsx --env-file=.env.local tests/storefront/sf3-about.test.mts
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PAGE_KEYS, PAGE_ROUTES, SECTION_INVENTORY, TOGGLEABLE_PAGE_KEYS, getSectionSpec, isPageKey, parseSectionInput, rowToFormValues } from "../../lib/cms/shared";
import { SECTION_ICON_NAMES } from "../../components/storefront/sections/section-icons";
import { SafeMarkdown, safeHref } from "../../components/storefront/about/SafeMarkdown";
import { ABOUT_EDITOR_DEFAULTS, resolveAbout } from "../../lib/storefront/about-content";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const read = (p: string) => readFileSync(new URL("../../" + p, import.meta.url), "utf8");
const TENANT = "tenantabc123";
const CLOUD = process.env.CLOUDINARY_CLOUD_NAME ?? "democloud";
const own = (name: string, tenant = TENANT) => `https://res.cloudinary.com/${CLOUD}/image/upload/v1/agrosphere/${tenant}/cms/${name}.jpg`;

describe("inventory", () => {
  it("about is a known, toggleable page with a route and six sections", () => {
    assert.ok(isPageKey("about"));
    assert.ok((PAGE_KEYS as readonly string[]).includes("about"));
    assert.ok((TOGGLEABLE_PAGE_KEYS as readonly string[]).includes("about"));
    assert.equal(PAGE_ROUTES.about, "/about");
    assert.deepEqual(SECTION_INVENTORY.about.map((s) => s.key), ["story", "mission", "values", "team", "trust", "cta"]);
    assert.ok(SECTION_INVENTORY.about.every((s) => s.live), "every About section is live, never the 'released later' notice");
  });
  it("editor starts from template copy for every section (never published automatically)", () => {
    for (const s of SECTION_INVENTORY.about) assert.ok(ABOUT_EDITOR_DEFAULTS[s.key], s.key);
  });
});

describe("validation (the API runs this authoritatively)", () => {
  const team = getSectionSpec("about", "team")!;
  const base = { headline: "Meet the team", subheadline: "", fields: {}, imageUrl: null };
  it("team photo: only this tenant's own upload, or empty", () => {
    const ok = parseSectionInput(team, { ...base, lists: { members: [{ photo: own("a"), name: "Ana", role: "Agronomist", bio: "" }, { photo: "", name: "Bo", role: "", bio: "" }] } }, SECTION_ICON_NAMES, TENANT);
    assert.equal(ok.ok, true);
    for (const bad of [own("a", "othertenant"), "https://evil.example/x.jpg", "javascript:alert(1)", "/images/x.png", "http://res.cloudinary.com/x"]) {
      const r = parseSectionInput(team, { ...base, lists: { members: [{ photo: bad, name: "Ana", role: "", bio: "" }] } }, SECTION_ICON_NAMES, TENANT);
      assert.equal(r.ok, false, bad);
      if (!r.ok) assert.ok(r.errors["lists.members.0.photo"]);
    }
  });
  it("list limits, field limits and icon whitelist", () => {
    const eight = Array.from({ length: 9 }, (_, i) => ({ photo: "", name: `P${i}`, role: "", bio: "" }));
    assert.equal(parseSectionInput(team, { ...base, lists: { members: eight } }, SECTION_ICON_NAMES, TENANT).ok, false);
    assert.equal(parseSectionInput(team, { ...base, lists: { members: [{ photo: "", name: "x".repeat(81), role: "", bio: "" }] } }, SECTION_ICON_NAMES, TENANT).ok, false);
    const values = getSectionSpec("about", "values")!;
    assert.equal(parseSectionInput(values, { ...base, headline: "V", lists: { items: [{ icon: "NotAnIcon", title: "t", description: "d" }] } }, SECTION_ICON_NAMES, TENANT).ok, false);
    assert.equal(parseSectionInput(values, { ...base, headline: "V", lists: { items: [{ icon: "ShieldCheck", title: "t", description: "d" }] } }, SECTION_ICON_NAMES, TENANT).ok, true);
    const story = getSectionSpec("about", "story")!;
    assert.equal(parseSectionInput(story, { headline: "S", subheadline: "", bodyText: "y".repeat(4001), imageUrl: null }, SECTION_ICON_NAMES, TENANT).ok, false);
    assert.equal(parseSectionInput(story, { headline: "S", subheadline: "", bodyText: "ok", imageUrl: own("hero") }, SECTION_ICON_NAMES, TENANT).ok, true);
    assert.equal(parseSectionInput(story, { headline: "S", subheadline: "", bodyText: "ok", imageUrl: own("hero", "other") }, SECTION_ICON_NAMES, TENANT).ok, false);
  });
  it("round trip: stored team row -> form values keeps the photo field", () => {
    const body = JSON.stringify({ members: [{ photo: own("a"), name: "Ana", role: "R", bio: "B" }] });
    const v = rowToFormValues(team, { headline: "T", subheadline: null, body, imageUrl: null });
    assert.equal(v.lists.members[0].photo, own("a"));
  });
});

describe("SafeMarkdown (XSS)", () => {
  const html = (t: string) => renderToStaticMarkup(h(SafeMarkdown, { text: t }));
  it("renders the supported subset", () => {
    const out = html("## Title\n\nHello **bold** and *it* and [site](https://example.com).\n\n- one\n- two\n\n1. a\n2. b");
    assert.match(out, /<h3[^>]*>Title<\/h3>/);
    assert.match(out, /<strong>bold<\/strong>/);
    assert.match(out, /<em>it<\/em>/);
    assert.match(out, /<a href="https:\/\/example.com\/"[^>]*rel="noopener noreferrer nofollow"[^>]*>site<\/a>/);
    assert.match(out, /<ul[^>]*><li>one<\/li><li>two<\/li><\/ul>/);
    assert.match(out, /<ol[^>]*><li>a<\/li><li>b<\/li><\/ol>/);
  });
  it("never emits raw HTML, scripts, event handlers or unsafe link schemes", () => {
    const attacks = [
      "<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "[x](javascript:alert(1))", "[x](JaVaScRiPt:alert(1))", "[x](data:text/html;base64,PHNjcmlwdD4=)",
      "[x](vbscript:msgbox(1))", "**<b onmouseover=alert(1)>x</b>**", "<iframe src=//evil></iframe>", "![img](https://evil/x.png)", "[x](  javascript:alert(1))",
    ];
    for (const a of attacks) {
      const out = html(a);
      assert.doesNotMatch(out, /<(script|iframe|img|b|svg|style)|href="javascript|href="data:|href="vbscript/i, a); // escaped text such as "onerror=" is harmless; real tags are not allowed
    }
    assert.equal(safeHref("javascript:alert(1)"), null);
    assert.equal(safeHref("data:text/html,x"), null);
    assert.ok(safeHref("mailto:a@b.co"));
    assert.match(html("<script>alert(1)</script>"), /&lt;script&gt;/);
  });
  it("huge and odd input does not hang or throw", () => {
    const t0 = Date.now();
    html("*".repeat(50000));
    html("[".repeat(20000) + "](" + "x".repeat(20000));
    html("**a".repeat(5000));
    html("\u0000‮\n\n\n\n- \n-");
    assert.ok(Date.now() - t0 < 4000, "linear time");
  });
});

describe("resolveAbout", () => {
  const copy = (o: Record<string, Partial<{ headline: string | null; subheadline: string | null; body: string | null; imageUrl: string | null }>>) =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { headline: null, subheadline: null, body: null, imageUrl: null, ...v }]));
  it("no published story means no page", () => {
    assert.equal(resolveAbout({}, "Store"), null);
    assert.equal(resolveAbout(copy({ mission: { headline: "M", body: "b" } }), "Store"), null);
    assert.equal(resolveAbout(copy({ story: { headline: null, body: null } }), "Store"), null);
  });
  it("story only: every other block is omitted; the store name token is replaced; bad photos are dropped", () => {
    const a = resolveAbout(copy({ story: { headline: "About {{storeName}}", body: "Hi", imageUrl: "javascript:alert(1)" } }), "Green Acres")!;
    assert.equal(a.story.title, "About Green Acres");
    assert.equal(a.story.imageUrl, null);
    assert.deepEqual([a.mission, a.values, a.team, a.trust, a.cta], [null, null, null, null, null]);
  });
  it("lists are clamped and cleaned", () => {
    const items = Array.from({ length: 9 }, (_, i) => ({ icon: "ShieldCheck", title: `T${i}`, description: "d" }));
    const a = resolveAbout(copy({ story: { headline: "S" }, values: { headline: "V", body: JSON.stringify({ items: [...items, { icon: "x", title: "", description: "" }] }) }, team: { headline: "T", body: JSON.stringify({ members: [{ photo: "javascript:1", name: "Ana", role: "R", bio: "B" }, { name: "" }, "junk", null] }) }, trust: { headline: "X", body: "{not json" }, cta: { headline: "Talk", body: JSON.stringify({ buttonLabel: "" }) } }), "S")!;
    assert.equal(a.values!.items.length, 6);
    assert.equal(a.team!.members.length, 1);
    assert.equal(a.team!.members[0].photo, null);
    assert.equal(a.trust, null, "malformed JSON hides the block instead of crashing");
    assert.equal(a.cta!.buttonLabel, "Contact us");
  });
});

describe("wiring scans", () => {
  it("the tenant page cannot collide with the marketing /about", () => {
    const proxy = read("proxy.ts");
    assert.match(proxy, /pathname === "\/about"/);
    assert.match(proxy, /url\.pathname = "\/our-story"/);
    assert.match(proxy, /pathname === "\/our-story"/);
  });
  it("gate lives in the segment layout (real 404): disabled OR unpublished", () => {
    const l = read("app/(storefront)/our-story/layout.tsx");
    assert.match(l, /assertStorefrontPageEnabled\("about"\)/);
    assert.match(l, /isAboutAvailable/);
    assert.match(l, /notFound\(\)/);
  });
  it("nav, footer and sitemap only advertise a live About page", () => {
    assert.match(read("app/(storefront)/layout.tsx"), /aboutLive \? \[\] : \["about"\]/);
    assert.match(read("constants/index.ts"), /pageKey: "about"/);
    assert.match(read("components/storefront/layout/StorefrontFooter.tsx"), /pageKey: "about"/);
    assert.match(read("lib/seo/robots-sitemap.ts"), /aboutLive && on\("about"\)/);
  });
  it("the page escapes everything: no raw HTML sink except JSON-LD", () => {
    const p = read("app/(storefront)/our-story/page.tsx");
    assert.equal((p.match(/dangerouslySetInnerHTML/g) ?? []).length, 1);
    assert.match(p, /application\/ld\+json/);
    assert.doesNotMatch(read("components/storefront/about/SafeMarkdown.tsx"), /dangerouslySetInnerHTML|innerHTML/);
  });
  it("loading boundary exists", () => {
    assert.ok(read("app/(storefront)/our-story/loading.tsx").includes("role=\"status\""));
  });
});

describe("real Neon: isolation and the PageConfig constraint", () => {
  const run = Date.now().toString(36);
  const subA = `sf3a-a-${run}`;
  const subB = `sf3a-b-${run}`;
  let A = "";
  let B = "";
  before(async () => {
    A = await createTenant(subA, "standard", "sf3a A");
    B = await createTenant(subB, "standard", "sf3a B");
  });
  after(async () => {
    if (A) await purgeTenant(A);
    if (B) await purgeTenant(B);
    const { prisma } = await import("../../lib/prisma");
    assert.equal(await prisma.tenant.count({ where: { subdomain: { startsWith: "sf3a-" } } }), 0, "throwaway tenants removed");
    await prisma.$disconnect();
  });
  it("A's published About rows are invisible to B; B can switch About off (constraint allows it)", async () => {
    const { withTenantContext } = await import("../../lib/auth-db");
    await withTenantContext(A, (tx) => tx.sectionContent.create({ data: { tenantId: A, pageKey: "about", sectionKey: "story", locale: "en", headline: "Secret story of A", body: "x", publishedAt: new Date() } }));
    const seenByB = await withTenantContext(B, (tx) => tx.sectionContent.findMany({ where: { pageKey: "about", tenantId: A } }));
    assert.equal(seenByB.length, 0, "RLS: another store's rows are invisible (platform marketing rows with tenantId NULL share the pageKey by design and stay separate)");
    const platformVisible = await withTenantContext(B, (tx) => tx.sectionContent.findMany({ where: { pageKey: "about", tenantId: B } }));
    assert.equal(platformVisible.length, 0);
    const bWrite = await withTenantContext(B, (tx) => tx.sectionContent.updateMany({ where: { pageKey: "about", tenantId: A }, data: { headline: "hacked" } }));
    assert.equal(bWrite.count, 0);
    await withTenantContext(B, (tx) => tx.pageConfig.create({ data: { tenantId: B, pageKey: "about", isEnabled: false } }));
    const cfg = await withTenantContext(B, (tx) => tx.pageConfig.findFirst({ where: { pageKey: "about" } }));
    assert.equal(cfg?.isEnabled, false);
    await assert.rejects(() => withTenantContext(B, (tx) => tx.pageConfig.create({ data: { tenantId: B, pageKey: "not-a-page", isEnabled: true } })), "unknown page keys are still rejected");
    // Regression (reported by the guard run): the live CHECKs must list 'about' both as a known page and as a page that may be switched off.
    const defs = await withTenantContext(B, (tx) => tx.$queryRaw<{ conname: string; d: string }[]>`SELECT conname::text AS conname, pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conrelid = '"PageConfig"'::regclass AND conname IN ('PageConfig_pageKey_known', 'PageConfig_core_pages_always_enabled')`);
    assert.equal(defs.length, 2);
    for (const c of defs) assert.match(c.d, /'about'/, `${c.conname} must allow about (apply migration 20261118120500_page_config_about)`);
    const aRow = await withTenantContext(A, (tx) => tx.sectionContent.findFirst({ where: { pageKey: "about", tenantId: A } }));
    assert.equal(aRow?.headline, "Secret story of A", "untouched");
  });
});
