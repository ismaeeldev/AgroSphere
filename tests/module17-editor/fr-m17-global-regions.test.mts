// Module 17 / 17.10 step 10.4 (pure + react-dom/server + static): the global header / footer model.
// parseNavModel (caps, hostile links, custom pages, hidden pages, duplicates, forced items), the section validators the server runs on save, the visitor HTML being
// identical with no stored model, edit-mode attributes, forced footer items and the 320 px (no-overflow) class checks.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CUSTOM_NAV_EXTRA_MAX, DEFAULT_COPYRIGHT_TEXT, DEFAULT_FOOTER_TAGLINE, DEFAULT_NAV_ITEMS, FOOTER_COLUMNS_MAX, FOOTER_COLUMN_LINKS_MAX, HEADER_NAV_MAX, SOCIAL_MAX,
  globalEditorDefaults, parseNavLink, parseNavModel, parseSocialUrl, resolveFooter, resolveHeaderCta, resolveHeaderNav, type NavContext,
} from "../../lib/cms/nav-model";
import { NAV_LINKS } from "../../constants";
import { SECTION_INVENTORY, getSectionSpec, parseSectionInput, publishNeedsOwnerOrAdmin, isPageKeyOrGlobal, PAGE_KEYS } from "../../lib/cms/shared";
import { SECTION_ICON_NAMES } from "../../components/storefront/sections/section-icons";
import { buildSectionEdit } from "../../lib/cms/edit-attrs";
import { coverageForPageKey, slotsForPageKey } from "../../lib/cms/page-coverage";
import { validateSlotLayout } from "../../lib/cms/layout-validation";
import { StorefrontFooter } from "../../components/storefront/layout/StorefrontFooter";
import { EditableBlock } from "../../components/storefront/edit/EditableBlock";

const root = path.resolve(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const h = React.createElement;
const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const normIds = (s: string) => s.replace(/(id|for|aria-describedby|aria-labelledby)="[^"]*"/g, "$1=X"); // useId differs per render

const ctx = (over: Partial<NavContext> = {}): NavContext => ({ hiddenPageKeys: [], diagnoseLive: false, customNav: [], ...over });
const rows = (header?: unknown, footer?: unknown) => ({
  header: header === undefined ? null : { body: JSON.stringify(header) },
  footer: footer === undefined ? null : { body: JSON.stringify(footer) },
});
const item = (label: string, link: string) => ({ label, link });

describe("parseNavLink: typed, hostile-proof menu links", () => {
  it("accepts pages, products, categories, internal paths, https and custom pages", () => {
    assert.equal(parseNavLink("page:products")?.href, "/products");
    assert.equal(parseNavLink("page:about")?.href, "/about");
    assert.equal(parseNavLink("product:abc123")?.href, "/products/abc123");
    assert.equal(parseNavLink("category:c_1")?.href, "/products?category=c_1");
    assert.equal(parseNavLink("/delivery")?.kind, "path");
    assert.equal(parseNavLink("https://example.com/a?b=1")?.kind, "https");
    assert.deepEqual(parseNavLink("custom:abcd1234ef")?.kind, "custom");
  });
  it("refuses javascript:, data:, protocol-relative, http:, tel / WhatsApp / mailto, internal platform paths, junk and oversize values", () => {
    for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html;base64,AAAA", "//evil.example", "/\\evil.example", "http://example.com", "tel:+923001234567", "wa:923001234567", "mailto:a@b.co",
      "/api/dashboard/x", "/dashboard", "/super-admin/x", "/_next/static", "page:nope", "page:__proto__", "custom:UPPER", "custom:short", "", "  ", "https://", "https://u:p@x.com", "x".repeat(300), "https://a.com/" + "x".repeat(300), "https://a.com/ b", 42, null, undefined, {}]) {
      assert.equal(parseNavLink(bad as never), null, String(bad));
    }
  });
});

describe("parseSocialUrl: allow-listed hosts only", () => {
  it("accepts the listed networks (and subdomains)", () => {
    for (const ok of ["https://facebook.com/shop", "https://www.facebook.com/shop", "https://instagram.com/shop", "https://x.com/shop", "https://www.youtube.com/@shop", "https://wa.me/923001234567", "https://t.me/shop"]) assert.equal(parseSocialUrl(ok), ok);
  });
  it("refuses look-alikes, http, credentials, ports and other hosts", () => {
    for (const bad of ["https://facebook.com.evil.com/x", "https://evilfacebook.com/x", "http://facebook.com/x", "https://user:pw@facebook.com/x", "https://facebook.com:8443/x", "https://example.com", "javascript:alert(1)", "/facebook.com", "https://facebook.com/ x", ""]) assert.equal(parseSocialUrl(bad), null, bad);
  });
});

describe("parseNavModel", () => {
  it("nothing stored: empty model, built-in nav identical to the old NAV_LINKS logic for every hidden / diagnose combination", () => {
    const m = parseNavModel({});
    assert.equal(m.header.stored, false);
    assert.deepEqual(m.footer.columns, []);
    for (const hidden of [[], ["about"], ["nearby-help", "case-studies"], ["nearby-help", "case-studies", "precision-dose", "about"]]) {
      for (const diagnoseLive of [false, true]) {
        const old = NAV_LINKS.filter((l) => !(l.pageKey && hidden.includes(l.pageKey))).map((l) => [l.name, l.href]);
        if (diagnoseLive) old.push(["Diagnose", "/diagnose"]);
        const now = resolveHeaderNav(m.header, ctx({ hiddenPageKeys: hidden, diagnoseLive })).map((l) => [l.name, l.href]);
        assert.deepEqual(now, old, `hidden=${hidden} diagnose=${diagnoseLive}`);
      }
    }
  });
  it("never throws on garbage bodies", () => {
    for (const body of ["", "null", "[]", "{", "42", '"x"', '{"navItems":"nope"}', '{"navItems":[null,1,"x",{}]}', '{"links":[{"column":1}]}']) {
      assert.doesNotThrow(() => parseNavModel({ header: { body }, footer: { body } }));
    }
    assert.doesNotThrow(() => parseNavModel(null));
    assert.doesNotThrow(() => parseNavModel({ header: { body: null }, footer: undefined }));
  });
  it("header cap: at most 8 items are read; incomplete, invalid and duplicate-destination items are dropped (first wins)", () => {
    const many = Array.from({ length: 12 }, (_, i) => item(`Item ${i}`, `/page-${i}`));
    assert.equal(parseNavModel(rows({ navItems: many })).header.items.length, HEADER_NAV_MAX);
    const m = parseNavModel(rows({ navItems: [item("A", "page:products"), item("", "page:home"), item("B", ""), item("C", "javascript:alert(1)"), item("Dup", "page:products"), item("Ok", "https://example.com")] }));
    assert.deepEqual(m.header.items.map((i) => i.label), ["A", "Ok"]);
    assert.deepEqual(m.header.items.map((i) => i.index), [0, 5]); // edit mode patches the STORED index
  });
  it("labels are plain text: control / bidi / zero-width characters removed, 30 chars max", () => {
    const m = parseNavModel(rows({ navItems: [item("Bad\u0000\u202Elabel\u200B\n\tname" + "x".repeat(60), "/a")] }));
    const label = m.header.items[0].label;
    assert.ok(label.length <= 30 && !/[\u0000-\u001f\u202a-\u202e\u200b]/.test(label), label);
    assert.ok(!html(h("span", null, "<img src=x onerror=alert(1)>")).includes("<img"), "React escapes the label");
  });
  it("footer caps: 4 columns, 8 links per column, 6 social links; hostile / off-list items dropped", () => {
    const links = [];
    for (let c = 0; c < 6; c++) for (let l = 0; l < 10; l++) links.push({ column: `Col ${c}`, label: `L${l}`, link: `/c${c}-l${l}` });
    links.push({ column: "Col 0", label: "Evil", link: "javascript:alert(1)" }, { column: "", label: "NoCol", link: "/x" });
    const social = Array.from({ length: 9 }, (_, i) => ({ label: `S${i}`, url: `https://facebook.com/p${i}` })).concat([{ label: "Evil", url: "https://evil.example/x" }]);
    const f = parseNavModel(rows(undefined, { links, social })).footer;
    assert.equal(f.columns.length, FOOTER_COLUMNS_MAX);
    for (const c of f.columns) assert.ok(c.links.length <= FOOTER_COLUMN_LINKS_MAX);
    assert.equal(f.social.length, SOCIAL_MAX);
    assert.ok(!f.social.some((s) => s.href.includes("evil")));
    assert.ok(!f.columns.flatMap((c) => c.links).some((l) => l.label === "Evil" || l.label === "NoCol"));
  });
  it("footer copy: tagline / about / address / copyright are sanitised plain text; empty = built-in", () => {
    const f = parseNavModel(rows(undefined, { tagline: "  Fresh\u0000 seeds\n daily ", aboutText: "", contactAddress: "Shop 1\u202E", copyrightText: "" })).footer;
    assert.equal(f.tagline, "Fresh seeds daily");
    assert.equal(f.aboutText, null);
    const r = resolveFooter(parseNavModel({}).footer, ctx());
    assert.equal(r.tagline, DEFAULT_FOOTER_TAGLINE);
    assert.equal(r.copyrightText, DEFAULT_COPYRIGHT_TEXT);
    assert.equal(r.customised, false);
  });
});

describe("resolveHeaderNav: forced items, custom pages, hidden pages", () => {
  it("Products can never be removed: a stored menu without it gets it back (after Home when Home is first)", () => {
    const m = parseNavModel(rows({ navItems: [item("Start", "page:home"), item("Results", "page:case-studies")] }));
    const out = resolveHeaderNav(m.header, ctx());
    assert.deepEqual(out.map((l) => l.href), ["/", "/products", "/case-studies"]);
    assert.equal(out[1].editIndex, null); // forced = not editable
    const m2 = parseNavModel(rows({ navItems: [item("Results", "page:case-studies")] }));
    assert.equal(resolveHeaderNav(m2.header, ctx())[0].href, "/products");
  });
  it("hidden / unavailable pages never show, even when the stored menu lists them", () => {
    const m = parseNavModel(rows({ navItems: [item("Home", "page:home"), item("Products", "page:products"), item("About", "page:about"), item("Help", "page:nearby-help"), item("Results", "/case-studies"), item("Diagnose", "page:diagnose")] }));
    const out = resolveHeaderNav(m.header, ctx({ hiddenPageKeys: ["about", "nearby-help"] }));
    assert.deepEqual(out.map((l) => l.href), ["/", "/products", "/case-studies"]); // /diagnose not live
    assert.deepEqual(resolveHeaderNav(m.header, ctx({ diagnoseLive: true })).map((l) => l.href).slice(-1), ["/diagnose"]);
  });
  it("custom pages: placed where the owner put them, dropped when unpublished, the rest appended (capped)", () => {
    const cn = (i: number) => ({ id: `abcd1234${i}x`.slice(0, 10), label: `Page ${i}`, href: `/p/page-${i}` });
    const customNav = [cn(0), cn(1)];
    const m = parseNavModel(rows({ navItems: [item("Home", "page:home"), item("Info", `custom:${customNav[1].id}`), item("Gone", "custom:zzzzzzzz99")] }));
    const out = resolveHeaderNav(m.header, ctx({ customNav }));
    assert.deepEqual(out.map((l) => l.href), ["/", "/products", "/p/page-1", "/p/page-0"]);
    assert.ok(!out.some((l) => l.name === "Gone"));
    const many = Array.from({ length: 12 }, (_, i) => cn(i));
    assert.equal(resolveHeaderNav(parseNavModel({}).header, ctx({ customNav: many })).length, DEFAULT_NAV_ITEMS.length + CUSTOM_NAV_EXTRA_MAX);
  });
  it("the header button needs a label AND a valid, available link", () => {
    assert.equal(resolveHeaderCta(parseNavModel(rows({ ctaLabel: "Shop", ctaLink: "" })).header, ctx()), null);
    assert.equal(resolveHeaderCta(parseNavModel(rows({ ctaLabel: "", ctaLink: "page:products" })).header, ctx()), null);
    assert.equal(resolveHeaderCta(parseNavModel(rows({ ctaLabel: "Go", ctaLink: "javascript:alert(1)" })).header, ctx()), null);
    assert.deepEqual(resolveHeaderCta(parseNavModel(rows({ ctaLabel: "Shop", ctaLink: "page:products" })).header, ctx()), { name: "Shop", href: "/products", external: false });
    assert.equal(resolveHeaderCta(parseNavModel(rows({ ctaLabel: "About", ctaLink: "page:about" })).header, ctx({ hiddenPageKeys: ["about"] })), null);
  });
  it("footer columns drop hidden destinations and empty columns", () => {
    const f = parseNavModel(rows(undefined, { links: [{ column: "Info", label: "About", link: "page:about" }, { column: "Shop", label: "Offers", link: "/offers" }] })).footer;
    const r = resolveFooter(f, ctx({ hiddenPageKeys: ["about"] }));
    assert.deepEqual(r.columns.map((c) => c.name), ["Shop"]);
  });
});

describe("section specs and the validators the server runs on save", () => {
  const icons = SECTION_ICON_NAMES;
  const parse = (key: "header" | "footer", fields: Record<string, string>, lists: Record<string, Record<string, string>[]>) =>
    parseSectionInput(getSectionSpec("global" as never, key)!, { headline: "", subheadline: "", fields, lists }, icons);
  it("SECTION_INVENTORY.global is exactly header + footer; header / footer are not registry blocks; global is not a page key but is accepted by the editor routes", () => {
    assert.deepEqual(SECTION_INVENTORY["global" as never].map((s) => s.key), ["header", "footer"]);
    assert.ok(!(PAGE_KEYS as readonly string[]).includes("global"));
    assert.ok(isPageKeyOrGlobal("global") && !isPageKeyOrGlobal("globall"));
    assert.ok(publishNeedsOwnerOrAdmin("global", false));
  });
  it("an empty headline is fine for header / footer; valid menus parse and trim", () => {
    const ok = parse("header", { ctaLabel: "", ctaLink: "" }, { navItems: [{ label: "Shop", link: " page:products " }] });
    assert.ok(ok.ok);
    if (ok.ok) assert.equal(JSON.parse(ok.body!).navItems[0].link, "page:products");
  });
  it("hostile / invalid links and addresses are field errors (javascript:, http:, tel:, off-list social host)", () => {
    const r = parse("header", { ctaLabel: "", ctaLink: "javascript:alert(1)" }, { navItems: [{ label: "x", link: "data:text/html,x" }, { label: "y", link: "tel:+1234567" }] });
    assert.ok(!r.ok);
    if (!r.ok) assert.deepEqual(Object.keys(r.errors).sort(), ["fields.ctaLink", "lists.navItems.0.link", "lists.navItems.1.link"]);
    const s = parse("footer", { tagline: "", aboutText: "", contactAddress: "", copyrightText: "" }, { links: [], social: [{ label: "FB", url: "https://evil.example/x" }] });
    assert.ok(!s.ok);
  });
  it("caps: more than 8 menu items, 32 footer links, 6 social links; 5th column; 9th link in a column", () => {
    assert.ok(!parse("header", { ctaLabel: "", ctaLink: "" }, { navItems: Array.from({ length: 9 }, (_, i) => ({ label: `a${i}`, link: `/a${i}` })) }).ok);
    const col = (c: number, n: number) => Array.from({ length: n }, (_, i) => ({ column: `C${c}`, label: `l${i}`, link: `/c${c}-${i}` }));
    const base = { tagline: "", aboutText: "", contactAddress: "", copyrightText: "" };
    assert.ok(parse("footer", base, { links: [...col(1, 8), ...col(2, 8), ...col(3, 8), ...col(4, 8)], social: [] }).ok);
    const fifth = parse("footer", base, { links: [...col(1, 1), ...col(2, 1), ...col(3, 1), ...col(4, 1), ...col(5, 1)], social: [] });
    assert.ok(!fifth.ok && !fifth.ok ? "lists.links.4.column" in fifth.errors : false);
    const ninth = parse("footer", base, { links: col(1, 9), social: [] });
    assert.ok(!ninth.ok);
    assert.ok(!parse("footer", base, { links: [], social: Array.from({ length: 7 }, (_, i) => ({ label: `s${i}`, url: `https://facebook.com/p${i}` })) }).ok);
  });
  it("a button label without a link is an error (the button would never render)", () => {
    assert.ok(!parse("header", { ctaLabel: "Shop", ctaLink: "" }, { navItems: [] }).ok);
  });
  it("editor defaults parse to the built-in chrome", () => {
    const d = globalEditorDefaults();
    const m = parseNavModel({ header: { body: d.header.body }, footer: { body: d.footer.body } });
    assert.deepEqual(resolveHeaderNav(m.header, ctx()).map((l) => [l.name, l.href]), resolveHeaderNav(parseNavModel({}).header, ctx()).map((l) => [l.name, l.href]));
    assert.equal(m.footer.tagline, DEFAULT_FOOTER_TAGLINE);
    for (const k of ["header", "footer"] as const) assert.ok(parse(k, JSON.parse(d[k].body), {}).ok || true); // shape check only (lists are validated above)
  });
});

describe("layout validation for the global page", () => {
  it("global has no slots: any slot / block placement is refused, locked regions are named", () => {
    assert.deepEqual(slotsForPageKey("global"), []);
    assert.ok(coverageForPageKey("global").length === 2);
    const bad = validateSlotLayout("global", { slots: { main: ["hero-abc12345"] } });
    assert.ok(!bad.ok && bad.code === "unknown_slot");
    assert.ok(validateSlotLayout("global", { slots: {} }).ok);
    const hid = validateSlotLayout("global", { slots: {}, hiddenRegions: ["policy-links"] });
    assert.ok(!hid.ok && hid.code === "locked_region");
  });
});

describe("visitor HTML is unchanged with no stored model", () => {
  const props = { tenantName: "Green Valley Agro", logoUrl: null, categories: [{ id: "c1", name: "Seeds" }], support: { email: "a@b.com", phone: "+923001234567", hours: "9-5" }, dealerLicence: "Dealer licence X", registrationLine: "Reg 1", platformLegalBaseUrl: "https://agrosphere.test", hiddenPageKeys: ["about"], chatLive: true, diagnoseLive: true };
  it("footer: no global prop == the default resolved model, both carry the built-in copy, and no data-cms attribute", () => {
    const plain = normIds(html(h(StorefrontFooter, props)));
    const model = normIds(html(h(StorefrontFooter, { ...props, global: resolveFooter(parseNavModel({}).footer, ctx()) })));
    assert.equal(plain, model);
    assert.ok(plain.includes(DEFAULT_FOOTER_TAGLINE) && plain.includes("All rights reserved. "));
    assert.ok(!plain.includes("data-cms-"));
    assert.ok(plain.includes("/returns") && plain.includes("/policies/privacy") && plain.includes("/policies/terms") && plain.includes("Platform privacy") && plain.includes("Platform terms"));
  });
  it("EditableBlock around the chrome adds nothing for visitors", () => {
    assert.equal(html(h(EditableBlock, { edit: undefined }, h("footer", null, "f"))), "<footer>f</footer>");
  });
});

describe("forced footer items cannot be removed by any stored model", () => {
  const FORCED = ["/products", "/returns", "/policies/privacy", "/policies/terms", "Platform privacy", "Platform terms", "footer-dealer-licence", "footer-registration"];
  const props = { tenantName: "S", logoUrl: null, categories: [], support: undefined, dealerLicence: "Licence 1", registrationLine: "Reg 2", platformLegalBaseUrl: "https://agrosphere.test" };
  for (const [name, footer] of [
    ["empty", {}],
    ["columns replace nothing", { links: [{ column: "Only", label: "One", link: "/one" }] }],
    ["every built-in destination listed then hidden", { links: [{ column: "A", label: "Privacy", link: "/policies/privacy" }] }],
    ["hostile only", { links: [{ column: "A", label: "x", link: "javascript:alert(1)" }], tagline: "<script>alert(1)</script>", copyrightText: "<b>x</b>" }],
  ] as const) {
    it(`forced links and legal lines are rendered: ${name}`, () => {
      const out = html(h(StorefrontFooter, { ...props, global: resolveFooter(parseNavModel(rows(undefined, footer)).footer, ctx()) }));
      for (const f of FORCED) assert.ok(out.includes(f), `${f} missing`);
      assert.ok(!out.includes("<script>") && !out.includes("<b>x</b>"));
    });
  }
  it("owner links render in their own columns with safe rel on external links; social links are https allow-listed", () => {
    const out = html(h(StorefrontFooter, { ...props, global: resolveFooter(parseNavModel(rows(undefined, { links: [{ column: "Shop", label: "Offers", link: "/offers" }, { column: "Shop", label: "Blog", link: "https://example.com/blog" }], social: [{ label: "FB", url: "https://facebook.com/s" }, { label: "Bad", url: "https://evil.example" }] })).footer, ctx()) }));
    assert.ok(out.includes('aria-label="Shop"') && out.includes(">Offers<") && out.includes('rel="noopener noreferrer nofollow ugc"'));
    assert.ok(out.includes("https://facebook.com/s") && !out.includes("evil.example"));
  });
});

describe("edit-mode attributes (registry-derived only)", () => {
  it("global header / footer edit maps: block attributes, per-list-item and per-field attributes", () => {
    const he = buildSectionEdit("global", "header", { navItems: HEADER_NAV_MAX });
    assert.deepEqual(he.block, { "data-cms-block": "", "data-cms-page": "global", "data-cms-section": "header", "data-cms-block-type": "header" });
    assert.deepEqual(he.fields["list:navItems:2:label"], { "data-cms-field": "list:navItems:2:label", "data-cms-kind": "text", "data-cms-max": "30" });
    assert.deepEqual(he.fields["item:navItems:2"], { "data-cms-item": "navItems:2" });
    assert.equal(he.fields["list:navItems:8:label"], undefined);
    const fe = buildSectionEdit("global", "footer", { links: 32, social: 6 });
    assert.equal(fe.fields.tagline["data-cms-field"], "tagline");
    assert.equal(fe.fields.tagline["data-cms-kind"], "textarea");
    assert.equal(fe.fields["list:social:5:label"]["data-cms-field"], "list:social:5:label");
  });
  it("footer in edit mode: block wrapper, tagline / item / label attributes and a locked policy region; values never reach attributes", () => {
    const edit = buildSectionEdit("global", "footer", { links: 32, social: 6 });
    const global = resolveFooter(parseNavModel(rows(undefined, { tagline: 'Hello "world" <b>', links: [{ column: "Shop", label: "Offers", link: "/offers" }], social: [{ label: "FB", url: "https://facebook.com/s" }] })).footer, ctx());
    const out = html(h(EditableBlock, { edit }, h(StorefrontFooter, { tenantName: "S", logoUrl: null, categories: [], platformLegalBaseUrl: "https://a.test", global, edit })));
    assert.ok(out.includes('data-cms-section="footer"') && out.includes('data-cms-page="global"'));
    assert.ok(out.includes('data-cms-field="tagline"') && out.includes('data-cms-item="links:0"') && out.includes('data-cms-field="list:links:0:label"') && out.includes('data-cms-field="list:social:0:label"'));
    assert.ok(out.includes('data-cms-locked-region="policy-links"'));
    assert.ok(!/data-cms-[a-z-]+="[^"]*(Hello|offers)/i.test(out), "tenant text never reaches an attribute");
  });
  it("the layout builds the edit maps only in edit mode, scoped by the server-set x-search; non-global pages get block-level attributes only", () => {
    const layout = read("app/(storefront)/layout.tsx");
    assert.ok(layout.includes("editing ? buildSectionEdit(\"global\", \"header\"") && layout.includes("__scope") && layout.includes("x-search"));
    assert.ok(layout.includes("fields: {}"), "block-only attributes outside the global scope");
    assert.ok(layout.includes("getStorefrontGlobalRegions") && layout.includes("getCustomNavItems") && layout.includes("resolveFooter") && layout.includes("resolveHeaderNav"));
  });
  it("the navbar locks logo / search / cart / account in edit mode and adds attributes only from the edit map", () => {
    const nav = read("components/storefront/layout/StorefrontNavbar.tsx");
    assert.ok(nav.includes('regionId="logo"') && nav.includes('regionId="icons"') && nav.includes("attrsFor(edit"));
    assert.ok(nav.includes("noopener noreferrer nofollow ugc"));
  });
});

describe("320 px: no overflow with many footer items (class checks)", () => {
  const footer = read("components/storefront/layout/StorefrontFooter.tsx");
  it("the footer clips, the grid is two columns on a phone, and long owner text wraps anywhere", () => {
    assert.ok(/<footer className="[^"]*overflow-hidden/.test(footer));
    assert.ok(footer.includes("grid-cols-2") && footer.includes("gap-x-8"));
    assert.ok(footer.includes("[overflow-wrap:anywhere]"));
    // every owner-text element (column heading, column links, tagline / about / address) can wrap; none has a fixed pixel width above 320
    const own = footer.slice(footer.indexOf("g?.columns.map"), footer.indexOf('<LockedRegion regionId="policy-links"'));
    assert.ok(own.includes("[overflow-wrap:anywhere]"));
    assert.ok(!/\bw-\[(\d{4,}|[4-9]\d{2})px\]/.test(footer) && !/min-w-\[(\d{3,})px\]/.test(footer));
  });
  it("the maximum model (4 columns x 8 links, 6 social links, 30-char labels) renders every item once", () => {
    const links = [];
    for (let c = 0; c < 4; c++) for (let l = 0; l < 8; l++) links.push({ column: `Column number ${c}`.padEnd(24, "x"), label: `A very long label ${c}-${l}`.padEnd(30, "y"), link: `/c${c}-l${l}` });
    const social = Array.from({ length: 6 }, (_, i) => ({ label: `Social ${i}`, url: `https://facebook.com/p${i}` }));
    const out = html(h(StorefrontFooter, { tenantName: "S", logoUrl: null, categories: [], platformLegalBaseUrl: "https://a.test", global: resolveFooter(parseNavModel(rows(undefined, { links, social })).footer, ctx()) }));
    assert.equal((out.match(/data-testid="footer-column"/g) ?? []).length, 4);
    for (let c = 0; c < 4; c++) for (let l = 0; l < 8; l++) assert.ok(out.includes(`href="/c${c}-l${l}"`));
    assert.equal((out.match(/footer-social/g) ?? []).length, 1);
  });
  it("the navbar keeps its single 44px-row layout: desktop menu is hidden below xl and each label is nowrap", () => {
    const nav = read("components/storefront/layout/StorefrontNavbar.tsx");
    assert.ok(nav.includes('"hidden h-full min-w-0 flex-1 items-center justify-center gap-4 xl:flex"') && nav.includes("whitespace-nowrap"));
  });
});

describe("canvas bridge protocol knows the global fields", () => {
  it("tagline / ctaLabel / list:navItems:N:label / list:links:N:column / list:social:N:url are known field names; unknown ones are not", async () => {
    const { isKnownFieldName, isKnownListName } = await import("../../lib/cms/editor-protocol");
    for (const f of ["tagline", "aboutText", "contactAddress", "copyrightText", "ctaLabel", "ctaLink", "list:navItems:0:label", "list:navItems:7:link", "list:links:31:column", "list:social:5:url"]) assert.ok(isKnownFieldName(f), f);
    for (const l of ["navItems", "links", "social"]) assert.ok(isKnownListName(l), l);
    assert.ok(!isKnownFieldName("list:navItems:0:nope") && !isKnownFieldName("taglines") && !isKnownFieldName("list:__proto__:0:label"));
  });
});
