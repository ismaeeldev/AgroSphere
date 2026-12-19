// Module 17 / 17.13 pure tests (no DB): slug / title rules, the reserved list vs the REAL app/(storefront) tree, templates vs the registry, coverage + isPageKey,
// sitemap shape, proxy has no /p special case, audit classification, route wrapping. Run: node --import tsx --test tests/module17-editor/fr-m17-custom-pages.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { CUSTOM_TEMPLATES, RESERVED_SLUGS, TEMPLATE_BLOCKS, checkSlug, checkTitle, customPageKey, customPageIdOf, isCustomPageKey, suggestSlug, CUSTOM_PAGE_KEY_RE, PLATFORM_RESERVED_WORDS } from "../../lib/cms/custom-pages-shared";
import { getBlockDefinition, SECTION_INVENTORY, getAddableBlocks } from "../../lib/cms/blocks/registry";
import { coverageForPageKey, slotsForPageKey } from "../../lib/cms/page-coverage";
import { isPageKey, parseSectionInput } from "../../lib/cms/shared";
import { validateSlotLayout } from "../../lib/cms/layout-validation";
import { tenantSitemap } from "../../lib/seo/robots-sitemap";
import { AUDIT_ACTIONS } from "../../lib/audit-actions";
import { AUDIT_ACTION_LABELS, AUDIT_ACTION_VISIBILITY } from "../../lib/audit/action-labels";
import { MATRIX_KEYS } from "../../lib/billing/feature-matrix";

const ROOT = join(import.meta.dirname, "..", "..");

test("slug rules: refuses uppercase, unicode, traversal, spaces, edge / double hyphens, short, long; accepts good ones", () => {
  for (const bad of ["Ab-c", "../etc", "a/b", "ab", "-abc", "abc-", "a--bc", "über-uns", "a b c", "abc.html", "x".repeat(61), "", "abc_def", "%2e%2e", "abc\n", "AbC"]) {
    const r = checkSlug(bad);
    assert.equal(r.ok, false, `"${bad}" must be refused`);
    if (!r.ok) assert.ok(["slug_invalid", "slug_reserved"].includes(r.code));
  }
  assert.equal(checkSlug(123 as never).ok, false);
  for (const good of ["abc", "delivery-info", "our-farms-2026", "a1b", "x".repeat(60)]) assert.equal(checkSlug(good).ok, true, good);
  assert.equal(checkSlug("x".repeat(60)).ok, true);
});

test("reserved words: every real top-level app/(storefront) directory + the platform words are reserved (slug_reserved)", () => {
  const dir = join(ROOT, "app/(storefront)");
  const tops = readdirSync(dir).filter((n) => statSync(join(dir, n)).isDirectory() && !/^\(.*\)$/.test(n) && !/^\[.*\]$/.test(n) && n !== "p");
  assert.ok(tops.length >= 18, `enumerated ${tops.length} storefront directories`);
  for (const t of tops) {
    assert.ok(RESERVED_SLUGS.has(t), `storefront route "${t}" must be a reserved slug (add it to STOREFRONT_ROUTE_WORDS)`);
    const r = checkSlug(t);
    assert.ok(!r.ok && r.code === "slug_reserved", t);
  }
  for (const w of ["api", "dashboard", "super-admin", "p", "_next", "about", "our-story", "sitemap.xml", "robots.txt", "manifest.webmanifest", "icon", "favicon.ico"]) assert.ok(RESERVED_SLUGS.has(w), w);
  assert.ok(PLATFORM_RESERVED_WORDS.includes("p"));
  // reserved words that fail the slug SHAPE (dots) are reported as invalid, still refused
  assert.equal(checkSlug("robots.txt").ok, false);
});

test("title rules and suggestSlug", () => {
  assert.equal(checkTitle("  Delivery   info ").ok, true);
  assert.deepEqual(checkTitle("  Delivery   info "), { ok: true, title: "Delivery info" });
  for (const bad of ["", "   ", "x".repeat(121), "<b>x</b>", "a\u0000b", 5]) assert.equal(checkTitle(bad as never).ok, false);
  assert.equal(suggestSlug("Delivery & Returns!"), "delivery-returns");
  assert.equal(suggestSlug("Café Ünïcode"), "cafe-unicode");
  assert.equal(suggestSlug("!!!"), "");
});

test("page keys: custom:<id> shape, isPageKey stays false (existence is checked per tenant at the route boundary)", () => {
  assert.ok(isCustomPageKey("custom:abcdefgh"));
  for (const bad of ["custom:", "custom:short", "custom:ABCDEFGH", "custom:abc/defgh", "custom:" + "a".repeat(33), "customabcdefgh", "custom:abcdefgh\n"]) assert.equal(CUSTOM_PAGE_KEY_RE.test(bad), false, bad);
  assert.equal(customPageIdOf(customPageKey("abcdefgh")), "abcdefgh");
  assert.equal(isPageKey("custom:abcdefgh"), false);
});

test("coverage + registry: a custom key is a Kind A page with above/below slots, no core sections, admits the content blocks", () => {
  const k = "custom:abcdefgh1234";
  const [e] = coverageForPageKey(k);
  assert.equal(e.kind, "A");
  assert.deepEqual([...slotsForPageKey(k)].sort(), ["above-content", "below-content"]);
  assert.deepEqual(SECTION_INVENTORY[k as never], []);
  assert.equal(validateSlotLayout(k, { slots: { "above-content": ["rich-text-abcdefgh"] } }).ok, true);
  assert.equal(validateSlotLayout(k, { slots: { main: ["rich-text-abcdefgh"] } }).ok, false);
  for (const t of ["rich-text", "image-text", "banner", "faq", "contact-info"]) assert.ok(getBlockDefinition(t)!.allowedPages.includes(k as never), t);
  assert.equal(getBlockDefinition("hero")!.allowedPages.includes(k as never), false, "core home blocks are not custom-page blocks");
  assert.ok(getAddableBlocks(k as never).length >= 5);
  assert.equal(getBlockDefinition("rich-text")!.allowedPages.includes("custom:UPPERCASE" as never), false);
  assert.equal(getBlockDefinition("rich-text")!.allowedPages.includes("nope" as never), false);
});

test("starter templates: 6, each block type registered and every values object passes the production parser", () => {
  assert.deepEqual([...CUSTOM_TEMPLATES], ["blank", "about", "delivery", "faq", "contact", "offer"]);
  for (const t of CUSTOM_TEMPLATES) {
    assert.ok(TEMPLATE_BLOCKS[t].length >= 1, t);
    for (const b of TEMPLATE_BLOCKS[t]) {
      const def = getBlockDefinition(b.type)!;
      assert.ok(def, b.type);
      const spec = { key: `${b.type}-x`, label: def.label, description: "", live: false, bodyMode: def.bodyMode ?? "json", hasImage: def.hasImage ?? false, bodyFields: def.fields.bodyFields, lists: def.fields.lists } as never;
      const p = parseSectionInput(spec, { ...b.values, blockType: undefined }, ["leaf"]);
      assert.equal(p.ok, true, `${t}/${b.type}: ${JSON.stringify((p as { errors?: unknown }).errors)}`);
    }
  }
});

test("sitemap lists published custom pages and nothing else of theirs", () => {
  const sm = tenantSitemap({ origin: "https://x.test", disabledPages: [], products: [], caseStudies: [], customPages: [{ slug: "delivery-info" }, { slug: "our-farms" }] });
  assert.ok(sm.some((e) => e.url === "https://x.test/p/delivery-info"));
  assert.ok(sm.some((e) => e.url === "https://x.test/p/our-farms"));
  assert.equal(tenantSitemap({ origin: "https://x.test", disabledPages: [], products: [], caseStudies: [] }).some((e) => e.url.includes("/p/")), false);
});

test("proxy.ts has no /p special case (only /about and /our-story are rewritten), and the route file exists", () => {
  const proxy = readFileSync(join(ROOT, "proxy.ts"), "utf8");
  assert.ok(!/pathname\s*(===|\.startsWith\()\s*["'`]\/p[\/"'`]/.test(proxy), "no /p branch in proxy.ts");
  assert.ok(/pathname === "\/our-story"/.test(proxy) && /pathname === "\/about"/.test(proxy));
  assert.ok(statSync(join(ROOT, "app/(storefront)/p/[slug]/page.tsx")).isFile());
});

test("audit actions: registered, labelled, classified visible; plan limit key is a matrix row", () => {
  for (const a of ["CUSTOM_PAGE_CREATED", "CUSTOM_PAGE_RENAMED", "CUSTOM_PAGE_DELETED", "CUSTOM_PAGE_PUBLISHED", "CUSTOM_PAGE_UNPUBLISHED"] as const) {
    const v = AUDIT_ACTIONS[a];
    assert.ok(v, a);
    assert.ok(v in AUDIT_ACTION_LABELS, `${a} label`);
    assert.equal((AUDIT_ACTION_VISIBILITY as Record<string, string>)[v], "visible", `${a} visibility`);
  }
  assert.ok(MATRIX_KEYS.has("custom-pages"));
});

test("the M3 migration: RLS ENABLE+FORCE+tenant_isolation+grants on both tables, CHECK NOT VALID with the custom regex, 3 plan limits", () => {
  const sql = readFileSync(join(ROOT, "prisma/migrations/20261215000200_custom_pages/migration.sql"), "utf8");
  for (const t of ["CustomPage", "PageRedirect"]) {
    assert.ok(sql.includes(`ALTER TABLE "${t}" ENABLE ROW LEVEL SECURITY`) && sql.includes(`ALTER TABLE "${t}" FORCE ROW LEVEL SECURITY`), t);
    assert.ok(sql.includes(`CREATE POLICY tenant_isolation ON "${t}"`) && sql.includes(`ON "${t}" TO app_user`), t);
  }
  assert.ok(/\^custom:\[a-z0-9\]\{8,32\}\$/.test(sql) && /NOT VALID;/.test(sql));
  for (const [tier, n] of [["startup", 3], ["standard", 10], ["business", 30]] as const) assert.ok(sql.includes(`'${tier}','custom-pages',true,${n}`), tier);
  const code = sql.split(String.fromCharCode(10)).filter((l) => !l.trim().startsWith("--")).join(" ");
  assert.ok(!/VALIDATE CONSTRAINT/.test(code), "VALIDATE runs as its own statement (scripts/module17/module17-validate-checks.mts)");
});

test("route files are wrapped (withErrorHandling) and mutating handlers use withCsrfCheck", () => {
  const base = join(ROOT, "app/api/dashboard/pages/custom");
  const files = ["route.ts", "[id]/route.ts", "[id]/duplicate/route.ts", "[id]/publish/route.ts", "[id]/unpublish/route.ts"];
  for (const f of files) {
    const src = readFileSync(join(base, f), "utf8");
    assert.ok(/withErrorHandling/.test(src), f);
    for (const m of src.matchAll(/export const (POST|PATCH|DELETE|PUT) = (.*);/g)) assert.ok(m[2].includes("withCsrfCheck"), `${f} ${m[1]}`);
  }
});
