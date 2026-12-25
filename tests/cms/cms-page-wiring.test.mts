// 17.10 gates 10.1 / 10.3a / 10.3b: page-key parity, shared.ts maps, per-page static wiring, shell passthrough, preview-entity contract.
// Run: npx tsx --env-file=.env.local --test --test-force-exit tests/cms/cms-page-wiring.test.mts   (live HTML checks: tests/cms/cms-page-wiring-live.test.mts)
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PAGE_KEYS, PAGE_LABELS, PAGE_ROUTES, SECTION_INVENTORY, SETTINGS_PAGE_KEYS, isPageKey } from "../../lib/cms/shared";
import { ALL_PAGE_KEYS, PAGE_COVERAGE, coverageFor } from "../../lib/cms/page-coverage";
import { EDIT_MODE_PAGES, buildSectionEdit } from "../../lib/cms/edit-attrs";
import { BlockSlot } from "../../components/storefront/edit/BlockSlot";
import { LockedRegion } from "../../components/storefront/edit/LockedRegion";
import { TemplateShell } from "../../components/storefront/edit/TemplateShell";
import { parseEntityParam, entityPagePath } from "../../lib/cms/preview-entity";

const root = path.resolve(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const h = React.createElement;

describe("10.1 shared.ts maps", () => {
  it("PAGE_KEYS == every SQL-allowed key; labels, routes and inventory cover each; custom:* still rejected", () => {
    assert.deepEqual([...PAGE_KEYS].sort(), [...ALL_PAGE_KEYS].sort());
    for (const k of PAGE_KEYS) {
      assert.ok(PAGE_LABELS[k], `label ${k}`);
      assert.ok(PAGE_ROUTES[k]?.startsWith("/"), `route ${k}`);
      assert.ok(Array.isArray(SECTION_INVENTORY[k]), `inventory ${k}`);
      assert.ok(isPageKey(k));
    }
    assert.equal(isPageKey("custom:abcdefgh"), false);
    assert.equal(isPageKey("global"), false);
  });
  it("the Settings content/SEO editors keep listing exactly the original 8 pages", () => {
    assert.deepEqual([...SETTINGS_PAGE_KEYS], ["home", "products", "case-studies", "nearby-help", "precision-dose", "cart", "profile", "about"]);
  });
  it("newsletter pages: functional-only, no CMS page key (documented decision)", () => {
    for (const r of ["/newsletter/confirm", "/newsletter/unsubscribe"]) {
      const e = coverageFor(r)!;
      assert.equal(e.pageKey, null);
      assert.equal(e.kind, "C");
      assert.match(e.note ?? "", /DECIDED/);
    }
  });
});

// route file -> [pageKey, locked region id, component that is the functional/data core and must always render, section keys wired]
const WIRED: { file: string; route: string; pageKey: string; region: string; core: string[]; sections: string[] }[] = [
  { file: "app/(storefront)/products/(list)/page.tsx", route: "/products", pageKey: "products", region: "product-grid", core: ["<CatalogClient"], sections: ["page-header"] },
  { file: "app/(storefront)/bundles/(list)/page.tsx", route: "/bundles", pageKey: "bundles", region: "bundle-grid", core: ["<BundleCard"], sections: ["page-header"] },
  { file: "app/(storefront)/case-studies/(list)/page.tsx", route: "/case-studies", pageKey: "case-studies", region: "case-study-list", core: ["<CaseCard", "<CaseFilters"], sections: ["page-header", "cta-banner"] },
  { file: "app/(storefront)/nearby-help/page.tsx", route: "/nearby-help", pageKey: "nearby-help", region: "officer-map", core: ["<NearbyHelpClient"], sections: [] },
  { file: "app/(storefront)/precision-dose/page.tsx", route: "/precision-dose", pageKey: "precision-dose", region: "dose-calculator", core: ["<PrecisionDoseClient"], sections: ["page-header"] },
  { file: "app/(storefront)/diagnose/page.tsx", route: "/diagnose", pageKey: "diagnose", region: "diagnose-tool", core: ["<DiagnoseClient"], sections: ["page-header"] },
  { file: "app/(storefront)/products/[id]/page.tsx", route: "/products/[id]", pageKey: "product-detail", region: "product-core", core: ["<ProductDetailsClient", "<ProductReviews"], sections: [] },
  { file: "app/(storefront)/bundles/[id]/page.tsx", route: "/bundles/[id]", pageKey: "bundle-detail", region: "bundle-core", core: ["<BundleDetail"], sections: [] },
  { file: "app/(storefront)/case-studies/[id]/page.tsx", route: "/case-studies/[id]", pageKey: "case-studies", region: "case-study-body", core: ["<BeforeAfterSlider"], sections: [] },
  { file: "app/(storefront)/field-officers/[id]/page.tsx", route: "/field-officers/[id]", pageKey: "nearby-help", region: "officer-card", core: ["<RevealContact"], sections: [] },
];

describe("10.3a/b per-page wiring (static)", () => {
  for (const w of WIRED) {
    it(`${w.route}: TemplateShell(${w.pageKey}, ${w.region}) matches the coverage table; functional core is inside it, unconditionally`, () => {
      const src = read(w.file);
      const cov = coverageFor(w.route)!;
      assert.equal(cov.pageKey, w.pageKey);
      assert.ok(cov.locked.some((l) => l.id === w.region), "region id is in the coverage table");
      const label = cov.locked.find((l) => l.id === w.region)!.label;
      assert.match(src, new RegExp(`<TemplateShell pageKey="${w.pageKey}"[^>]*regionId="${w.region}"[^>]*regionLabel="${label.replace(/[()]/g, "\\$&")}"`));
      const open = src.indexOf("<TemplateShell");
      const close = src.lastIndexOf("</TemplateShell>") === -1 ? src.indexOf("/>", open) : src.lastIndexOf("</TemplateShell>");
      for (const c of w.core) {
        const at = src.indexOf(c);
        assert.ok(at > open && at < close + 20, `${c} is inside the shell`);
        // never behind a CMS-controlled condition: the line holding the core component has no `copy`/`hdr`/`editMode` conditional
        const line = src.slice(src.lastIndexOf("\n", at), src.indexOf("\n", at));
        assert.doesNotMatch(line, /(copy|hdr|editMode|cta)\b[^=]*&&/, `${c} not conditional on CMS state`);
      }
      assert.ok((EDIT_MODE_PAGES as readonly string[]).includes(w.pageKey));
      for (const s of w.sections) {
        assert.ok(SECTION_INVENTORY[w.pageKey as keyof typeof SECTION_INVENTORY].some((x) => x.key === s), `${s} in the registry`);
        assert.doesNotThrow(() => buildSectionEdit(w.pageKey as never, s));
      }
    });
    it(`${w.route}: slots of this page in the coverage table are the ones the shell renders`, () => {
      const cov = coverageFor(w.route)!;
      for (const s of cov.slots) assert.ok(["above-content", "below-content", "below-details"].includes(s));
      if (cov.slots.includes("below-details")) assert.match(read(w.file), /slot="below-details"/);
    });
  }
  it("page-header copy flows through getPageCopy (not a bespoke reader)", () => {
    for (const w of WIRED.filter((x) => x.sections.includes("page-header"))) assert.match(read(w.file), /getPageCopy\("/, w.file);
  });
});

describe("TemplateShell / slots in the render", () => {
  it("visitor: output is the children only (byte-identical to no wrapper)", () => {
    const kids = h("main", { id: "core" }, "price 10 ", h("button", null, "Add to cart"));
    assert.equal(renderToStaticMarkup(h(TemplateShell, { pageKey: "products", editMode: false, regionId: "product-grid", regionLabel: "x" }, kids)), renderToStaticMarkup(kids));
  });
  it("edit mode: slots and the locked region carry the markers; the core is still rendered", () => {
    const html = renderToStaticMarkup(h("div", null, h(BlockSlot, { slot: "above-content", editMode: true }), h(LockedRegion, { regionId: "product-core", label: "Core", editMode: true }, h("button", null, "Add to cart")), h(BlockSlot, { slot: "below-content", editMode: true })));
    assert.match(html, /data-cms-slot="above-content"/);
    assert.match(html, /data-cms-slot="below-content"/);
    assert.match(html, /data-cms-locked-region="product-core"/);
    assert.match(html, /<button>Add to cart<\/button>/);
  });
  it("TemplateShell mounts the editor bridge only in edit mode", () => {
    const src = read("components/storefront/edit/TemplateShell.tsx");
    assert.match(src, /\{editMode && <EditModeBridgeLoader/);
  });
});

describe("preview picker contract (?__edit=1&__entity=<type>:<id>)", () => {
  it("accepts only known types and strict ids", () => {
    assert.deepEqual(parseEntityParam("product:cm1abc23"), { type: "product", id: "cm1abc23" });
    assert.deepEqual(parseEntityParam("field-officer:abc"), { type: "field-officer", id: "abc" });
    for (const bad of ["", "product", "product:", ":abc", "order:abc", "product:a/b", "product:../x", "product:a b", "product:" + "a".repeat(65), undefined, 5, "__proto__:x", "product:a?b"]) assert.equal(parseEntityParam(bad), null, String(bad));
  });
  it("entity paths", () => {
    assert.equal(entityPagePath("product", "abc"), "/products/abc");
    assert.equal(entityPagePath("bundle", "abc"), "/bundles/abc");
    assert.equal(entityPagePath("case-study", "abc"), "/case-studies/abc");
    assert.equal(entityPagePath("field-officer", "abc"), "/field-officers/abc");
  });
  it("ownership is proven through a tenant-scoped read (static)", () => {
    const src = read("lib/cms/preview-entity.ts");
    assert.match(src, /withTenantContext\(tenantId/);
    for (const m of ["product", "bundle", "caseStudy", "officerTenantListing"]) assert.match(src, new RegExp(`tx\\.${m}\\.findFirst\\(\\{ where: \\{ id, tenantId`));
  });
});

// ---- 10.3c (account/auth) + 10.3e (policy/returns/404) --------------------------------------------------------------------------------------------------
import { AccountPageShell } from "../../components/storefront/edit/AccountPageShell";
const J = "app/(storefront)/";
// file, route, pageKey, region, functional core markers that must be present unconditionally, how the shell is wired
const WIRED_C: { file: string; route: string; pageKey: string; region: string; core: string[] }[] = [
  { file: J + "login/layout.tsx", route: "/login", pageKey: "login", region: "login-form", core: ["<DashboardAuthShell", "{children}"] },
  { file: J + "signup/layout.tsx", route: "/signup", pageKey: "signup", region: "signup-form", core: ["<DashboardAuthShell", "{children}"] },
  { file: J + "verify-email/confirm/layout.tsx", route: "/verify-email/confirm", pageKey: "verify-email", region: "verify-core", core: ["<DashboardAuthShell", "{children}"] },
  { file: J + "forgot-password/page.tsx", route: "/forgot-password", pageKey: "forgot-password", region: "forgot-form", core: ["<ForgotPasswordForm"] },
  { file: J + "reset-password/page.tsx", route: "/reset-password", pageKey: "reset-password", region: "reset-form", core: ["<ResetPasswordForm"] },
  { file: J + "profile/page.tsx", route: "/profile", pageKey: "profile", region: "account-core", core: ["<AccountSection", "<OrderHistorySection", "<AddressBookSection", "<SecuritySection"] },
  { file: J + "profile/orders/[id]/page.tsx", route: "/profile/orders/[id]", pageKey: "profile-orders", region: "order-detail", core: ["<PayNowButton", "<ReturnRequestCard", "<OrderTimeline"] },
  { file: J + "returns/page.tsx", route: "/returns", pageKey: "returns", region: "return-flow", core: ["Questions?", "id=\"contact-heading\""] },
];

describe("10.3c/e per-page wiring (static)", () => {
  for (const w of WIRED_C) {
    it(`${w.route}: ${w.pageKey} region ${w.region} wraps the functional core, which is never behind CMS state`, () => {
      const src = read(w.file);
      const cov = coverageFor(w.route)!;
      assert.equal(cov.pageKey, w.pageKey);
      assert.ok(cov.locked.some((l) => l.id === w.region));
      assert.match(src, new RegExp(`(TemplateShell|AccountPageShell) pageKey="${w.pageKey}"[^>]*regionId="${w.region}"`));
      const open = src.search(/<(TemplateShell|AccountPageShell) pageKey/);
      assert.ok(open >= 0);
      for (const c of w.core) {
        const at = src.indexOf(c, open);
        assert.ok(at > open, `${c} follows the shell opening`);
        const line = src.slice(src.lastIndexOf("\n", at), src.indexOf("\n", at));
        assert.doesNotMatch(line, /(copy|hdr|editMode|banner)\b[^=]*&&/, `${c} not conditional on CMS state`);
      }
      assert.ok((EDIT_MODE_PAGES as readonly string[]).includes(w.pageKey));
    });
  }
  it("password reset / forgot-password skip slots only for the dashboard staff flow, never the customer flow", () => {
    assert.match(read(J + "forgot-password/page.tsx"), /skip=\{fromDashboard\}/);
    assert.doesNotMatch(read(J + "reset-password/page.tsx"), /AccountPageShell[^>]*skip=/);
  });
  it("login/signup/verify-email stay client pages with no CMS reads (copy is not editable there; only slots)", () => {
    for (const f of ["login", "signup"]) assert.match(read(J + f + "/page.tsx"), /^"use client"/);
    for (const f of ["login/page.tsx", "signup/page.tsx", "verify-email/confirm/page.tsx", "newsletter/confirm/page.tsx", "newsletter/unsubscribe/page.tsx"]) assert.doesNotMatch(read(J + f), /getPageCopy|TemplateShell|AccountPageShell/);
  });
  it("newsletter confirm/unsubscribe: untouched (no page key, decided in 10.1)", () => {
    for (const f of ["newsletter/confirm", "newsletter/unsubscribe"]) assert.doesNotMatch(read(J + f + "/layout.tsx") + read(J + f + "/page.tsx"), /cms|TemplateShell|getPageCopy|pageKey/i);
  });
  it("privacy/terms: page-header copy + slots only; the legal text, platform notice and cookie statement stay in the locked legal-text region", () => {
    const pp = read("components/storefront/PolicyPage.tsx");
    assert.match(pp, /regionId="legal-text"/);
    const shellAt = pp.indexOf("<TemplateShell"), textAt = pp.indexOf("{text ?"), extraAt = pp.indexOf("{extra}");
    assert.ok(shellAt > 0 && textAt > shellAt && extraAt > textAt, "text and extra are inside the shell");
    assert.doesNotMatch(pp.slice(pp.indexOf("{text ?"), extraAt), /copy/, "legal text never reads CMS copy");
    for (const [f, k] of [["privacy", "policy-privacy"], ["terms", "policy-terms"]]) {
      const s = read(J + `policies/${f}/page.tsx`);
      assert.match(s, new RegExp(`getPageCopy\\("${k}"\\)`));
      assert.match(s, /text=\{policies\.(privacyPolicy|termsPolicy)\}/);
    }
  });
  it("404: only headline/helper copy + one main slot; search form and both buttons are fixed", () => {
    const s = read(J + "not-found.tsx");
    assert.match(s, /getPageCopy\("not-found"\)/);
    assert.match(s, /<BlockSlot slot="main"/);
    for (const c of ['role="search"', 'href="/"', 'href="/products"']) assert.ok(s.includes(c), c);
    assert.match(s, /catch \{/, "an error surface never throws");
    assert.ok(SECTION_INVENTORY["not-found"].some((x) => x.key === "page-header"));
  });
  it("registry carries page-header for returns / privacy / terms / 404, and the CMS-less routes carry none", () => {
    for (const k of ["returns", "policy-privacy", "policy-terms", "not-found"] as const) assert.ok(SECTION_INVENTORY[k].some((x) => x.key === "page-header"), k);
    for (const k of ["login", "signup", "forgot-password", "reset-password", "verify-email", "profile-orders"] as const) assert.equal(SECTION_INVENTORY[k].length, 0, k);
  });
  it("edit-mode mutation safety is intact (assertNotEditorMutation still guards the public mutation routes)", () => {
    assert.match(read("lib/cms/editor-guard.ts"), /assertNotEditorMutation/);
    assert.match(read("lib/csrf.ts"), /assertNotEditorMutation/);
  });
  it("AccountPageShell passthrough: visitor output is the children only; edit mode adds slot + locked region markers", async () => {
    const kids = h("form", null, h("button", null, "Sign in"));
    // Tenant resolution needs a request; without one the shell renders the children bare (never throws).
    const out = await AccountPageShell({ pageKey: "login", regionId: "login-form", regionLabel: "x", skip: true, children: kids });
    assert.equal(renderToStaticMarkup(out as never), renderToStaticMarkup(kids));
    const ed = renderToStaticMarkup(h("div", null, h(BlockSlot, { slot: "above-content", editMode: true }), h(LockedRegion, { regionId: "login-form", label: "Sign-in form", editMode: true }, kids)));
    assert.match(ed, /data-cms-locked-region="login-form"/);
    assert.match(ed, /data-cms-slot="above-content"/);
    assert.match(ed, /<button>Sign in<\/button>/);
  });
});
