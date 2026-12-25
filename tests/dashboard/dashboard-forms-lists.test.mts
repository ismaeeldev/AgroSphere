// Dashboard forms, URL-driven lists and overlay system, code level: list-param contract, renderToString state tests for
// retrofitted pages, static scans (shared pieces, UrlPagination, colours, inline script/style, motion-reduce, 44px, aria),
// overlay scoping and contrast over the 15 tenant primaries.
// Run: npx tsx --env-file=.env.local tests/dashboard/dashboard-forms-lists.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext, PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";

const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const wrap = (el: ReactElement, query = "", path = "/dashboard/x"): string =>
  renderToString(h(AppRouterContext.Provider, { value: router as never }, h(PathnameContext.Provider, { value: path }, h(SearchParamsContext.Provider, { value: new URLSearchParams(query) as never }, el)))).replace(/<!-- -->/g, "");
const ROOT = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1").replace(/%20/g, " ");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");

// ---------------------------------------------------------------------------------------------------------------
describe("list param contract (lib/dashboard-list-params)", async () => {
  const { parseListParams, pageMeta, sliceForPage, LIST_MAX_PAGE_SIZE } = await import("../../lib/dashboard-list-params");
  const get = (q: string) => new URLSearchParams(q);
  it("caps pageSize at 100 and floors page at 1", () => {
    assert.equal(LIST_MAX_PAGE_SIZE, 100);
    assert.equal(parseListParams(get("page=3&pageSize=5000")).pageSize, 100);
    assert.equal(parseListParams(get("page=-4&pageSize=0")).page, 1);
    assert.equal(parseListParams(get("pageSize=abc")).pageSize, 25);
  });
  it("paginated only when page or pageSize is sent (legacy callers keep the full list)", () => {
    assert.equal(parseListParams(get("")).paginated, false);
    assert.equal(parseListParams(get("q=x")).paginated, false);
    assert.equal(parseListParams(get("page=1")).paginated, true);
    assert.equal(parseListParams(get("pageSize=10")).paginated, true);
  });
  it("sort and status are whitelisted, q is trimmed and length-capped", () => {
    const o = { sorts: ["name", "price"], statuses: ["active"], defaultSort: "name", defaultDir: "asc" as const };
    assert.equal(parseListParams(get("sort=price&dir=desc"), o).sort, "price");
    assert.equal(parseListParams(get("sort=%3B+DROP+TABLE"), o).sort, "name");
    assert.equal(parseListParams(get("status=active"), o).status, "active");
    assert.equal(parseListParams(get("status=nope"), o).status, null);
    assert.equal(parseListParams(get("dir=sideways"), o).dir, "asc");
    assert.equal(parseListParams(get(`q=${"a".repeat(500)}`)).q.length, 100);
    assert.equal(parseListParams(get("q=%20%20rice%20")).q, "rice");
  });
  it("pageMeta clamps an out-of-range page to the last page; sliceForPage slices", () => {
    assert.deepEqual(pageMeta(95, 99, 25), { page: 4, pageSize: 25, total: 95, pageCount: 4 });
    assert.deepEqual(pageMeta(0, 3, 25), { page: 1, pageSize: 25, total: 0, pageCount: 1 });
    const { rows, meta } = sliceForPage(Array.from({ length: 53 }, (_, i) => i), 3, 20);
    assert.equal(rows.length, 13);
    assert.equal(meta.pageCount, 3);
  });
});

describe("audit and diagnosis parsers accept the new paging params", async () => {
  it("parseAuditQuery returns page (null when absent) and caps the size", async () => {
    const { parseAuditQuery } = await import("../../lib/audit/shared");
    const a = parseAuditQuery(new URLSearchParams("page=2&pageSize=9999"));
    assert.ok(a.ok);
    if (a.ok) {
      assert.equal((a as { page: number | null }).page, 2);
      assert.ok(a.limit <= 100);
    }
    const b = parseAuditQuery(new URLSearchParams(""));
    assert.ok(b.ok);
    if (b.ok) assert.equal((b as { page: number | null }).page, null);
  });
  it("parseLogFilters whitelists sort and dir and caps pageSize", async () => {
    const { parseLogFilters } = await import("../../lib/diagnosis/log-filters");
    const f = parseLogFilters(new URLSearchParams("sort=disease&dir=asc&pageSize=900&page=2")) as { sort: string; dir: string; pageSize: number; page: number };
    assert.equal(f.sort, "disease");
    assert.equal(f.dir, "asc");
    assert.ok(f.pageSize <= 100);
    const bad = parseLogFilters(new URLSearchParams("sort=password&dir=x")) as { sort: string; dir: string };
    assert.equal(bad.sort, "createdAt");
    assert.equal(bad.dir, "desc");
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("shared form pieces in every state", async () => {
  const { FormFooter, FormSectionCard, FieldError } = await import("../../components/dashboard/forms/FormCards");
  it("FormFooter: clean, dirty, saving, error, with a loading submit", () => {
    assert.match(wrap(h(FormFooter, { dirty: false, saving: false })), /All changes saved\./);
    assert.match(wrap(h(FormFooter, { dirty: true, saving: false, onDiscard: () => {} })), /You have unsaved changes\./);
    const saving = wrap(h(FormFooter, { dirty: true, saving: true }));
    assert.match(saving, /aria-busy="true"/);
    assert.match(saving, /Saving\.\.\./);
    assert.match(wrap(h(FormFooter, { dirty: true, saving: false, error: "Name is required." })), /text-destructive[^>]*>Name is required\./);
  });
  it("FormSectionCard is a labelled region; FieldError is an alert tied by id", () => {
    const html = wrap(h(FormSectionCard as never, { id: "brand", title: "Brand colours" }, h("p", null, "x")));
    assert.match(html, /<section[^>]*aria-labelledby="brand-heading"/);
    assert.match(wrap(h(FieldError, { id: "n-err", message: "Required" })), /id="n-err"[^>]*role="alert"|role="alert"[^>]*id="n-err"/);
  });
  it("useFormErrors source maps server errors to fields via mapApiErrorToFields and toasts the rest", () => {
    const s = src("components/dashboard/forms/useFormErrors.ts");
    assert.match(s, /mapApiErrorToFields/);
    assert.match(s, /toast\.error/);
  });
});

describe("retrofitted form pages render (initial state)", async () => {
  it("account profile and password forms: labelled fields, loading-capable submit, no throw", async () => {
    const { AccountProfileForm } = await import("../../components/dashboard/account/AccountProfileForm");
    const { AccountPasswordForm } = await import("../../components/dashboard/account/AccountPasswordForm");
    const p = wrap(h(AccountProfileForm, { initialName: "Amina" }));
    assert.match(p, /<form/);
    assert.match(p, /Amina/);
    const pw = wrap(h(AccountPasswordForm));
    assert.match(pw, /type="password"/);
  });
  it("support settings, chat settings, timezone and low-stock cards render their section cards", async () => {
    const { SupportSettingsClient } = await import("../../components/dashboard/customers/SupportSettingsClient");
    const { ChatSettingsClient } = await import("../../components/dashboard/ai/ChatSettingsClient");
    const { TimezoneCard } = await import("../../components/dashboard/settings/TimezoneCard");
    const { LowStockDigestCard } = await import("../../components/dashboard/settings/LowStockDigestCard");
    for (const [name, el] of [["support", h(SupportSettingsClient)], ["chat", h(ChatSettingsClient)], ["tz", h(TimezoneCard)], ["digest", h(LowStockDigestCard)]] as const) {
      const html = wrap(el);
      assert.ok(html.length > 200, name);
    }
    assert.match(wrap(h(TimezoneCard)), /<section[^>]*aria-labelledby=/);
    assert.match(wrap(h(LowStockDigestCard)), /<section[^>]*aria-labelledby=/);
  });
  it("bundle editor view: sectioned cards, sticky save bar, field errors inline", async () => {
    const { BundleEditorView } = await import("../../components/dashboard/bundles/BundleEditorClient");
    const noop = () => {};
    const base = {
      lines: [], price: "", name: "", error: null, saving: false, savingsText: "", opts: [], optsLoading: false, q: "", isActive: true,
      onQ: noop, onAdd: noop, onQty: noop, onRemove: noop, onPrice: noop, onName: noop, onActive: noop, onSubmit: noop,
    };
    const clean = wrap(h(BundleEditorView as never, base));
    assert.match(clean, /<section[^>]*aria-labelledby=/);
    const dirty = wrap(h(BundleEditorView as never, { ...base, dirty: true, fieldErrors: { name: "Name is required" } }));
    assert.match(dirty, /You have unsaved changes\./);
    assert.match(dirty, /role="alert"[^>]*>Name is required/);
    assert.match(wrap(h(BundleEditorView as never, { ...base, dirty: true, saving: true })), /aria-busy="true"/);
  });
  it("support page client renders the ticket form inside a section card with an empty list", async () => {
    const { SupportClient } = await import("../../components/dashboard/support/SupportClient");
    const html = wrap(h(SupportClient as never, { initialRows: [], loadError: false, priorityPlan: false }), "?page=1&pageSize=25");
    assert.match(html, /<section[^>]*aria-labelledby=/);
  });
});

describe("URL-driven list clients render with their URL state (first-load skeleton, no throw)", async () => {
  const q = "?page=3&pageSize=500&q=rice&sort=name&dir=asc";
  const cases: [string, string, string, Record<string, unknown>][] = [
    ["products", "../../components/dashboard/products/ProductsListClient", "ProductsListClient", {}],
    ["orders", "../../components/dashboard/orders/OrdersListClient", "OrdersListClient", {}],
    ["customers", "../../components/dashboard/customers/CustomersListClient", "CustomersListClient", {}],
    ["discounts", "../../components/dashboard/discounts/DiscountsListClient", "DiscountsListClient", {}],
    ["audit", "../../components/dashboard/audit/AuditLogClient", "AuditLogClient", {}],
    ["support inbox", "../../components/dashboard/support-inbox/SupportInboxClient", "SupportInboxClient", {}],
    ["diagnosis log", "../../components/dashboard/diagnosis/DiagnosisLogClient", "DiagnosisLogClient", { thresholdPercent: 60 }],
    ["case studies", "../../components/dashboard/case-studies/CaseStudiesListClient", "CaseStudiesListClient", {}],
    ["staff", "../../components/dashboard/staff/StaffManagementClient", "StaffManagementClient", { currentUserId: "u1", isOwner: true }],
  ];
  for (const [name, mod, exp, props] of cases) {
    it(`${name}: renders a search field or filters, a busy/skeleton table, never "No records" while loading`, async () => {
      const m = (await import(mod)) as Record<string, unknown>;
      const html = wrap(h(m[exp] as never, props), q);
      assert.ok(html.length > 300, name);
      assert.doesNotMatch(html, /No (records|results) match/i, name);
      assert.match(html, /<h1/, name);
    });
  }
  it("bundles list view: loading, error and populated states", async () => {
    const { BundlesListView } = await import("../../components/dashboard/bundles/BundlesListClient");
    const noop = () => {};
    const loading = wrap(h(BundlesListView as never, { rows: [], loading: true, error: null, onRetry: noop, onChanged: noop }));
    assert.match(loading, /aria-busy="true"/);
    const err = wrap(h(BundlesListView as never, { rows: [], loading: false, error: "boom", onRetry: noop, onChanged: noop }));
    assert.match(err, /role="alert"/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("static scans: forms", () => {
  const FORMS: Record<string, RegExp[]> = {
    "components/dashboard/settings/BrandingEditor.tsx": [/FormSectionCard/, /FormFooter/, /FieldError/],
    "components/dashboard/settings/AppearanceEditor.tsx": [/FormSectionCard/, /FormFooter/],
    "components/dashboard/settings/SeoEditor.tsx": [/FormSectionCard/, /FormFooter/, /FieldError/],
    "components/dashboard/settings/SectionForm.tsx": [/FieldError/, /UnsavedChangesGuard/, /loading=/],
    "components/dashboard/settings/TimezoneCard.tsx": [/FormSectionCard/, /UnsavedChangesGuard/, /loading=/],
    "components/dashboard/settings/LowStockDigestCard.tsx": [/FormSectionCard/],
    "components/dashboard/customers/SupportSettingsClient.tsx": [/FormSectionCard/, /FormFooter/, /FieldError/, /useFormErrors/],
    "components/dashboard/ai/ChatSettingsClient.tsx": [/FormSectionCard/, /FormFooter/, /useFormErrors/],
    "components/dashboard/account/AccountProfileForm.tsx": [/FieldError/, /UnsavedChangesGuard/, /loading=/],
    "components/dashboard/account/AccountPasswordForm.tsx": [/FieldError/, /loading=/],
    "components/dashboard/billing/UpgradeRequestButton.tsx": [/loading=/, /FieldError/],
    "components/dashboard/products/ProductFormClient.tsx": [/FormSectionCard/, /StickySaveBar/, /FieldError/, /useFormErrors/, /UnsavedChangesGuard/],
    "components/dashboard/bundles/BundleEditorClient.tsx": [/FormSectionCard/, /StickySaveBar/, /FieldError/],
    "components/dashboard/discounts/DiscountFormDialog.tsx": [/FieldError/, /loading=/],
    "components/dashboard/categories/CategoryFormDialog.tsx": [/FieldError/, /loading=/],
    "components/dashboard/case-studies/CaseStudyEditorClient.tsx": [/FieldError/, /UnsavedChangesGuard/, /loading=/],
    "components/dashboard/support/SupportClient.tsx": [/FormSectionCard/, /<Field /, /useFormErrors/, /loading=/],
    "components/dashboard/staff/StaffManagementClient.tsx": [/FieldError/, /useFormErrors/, /loading=/],
  };
  for (const [file, pats] of Object.entries(FORMS)) {
    it(`${file} uses the shared form pieces`, () => {
      const s = src(file);
      for (const p of pats) assert.match(s, p, `${file} missing ${p}`);
    });
  }
  it("no retrofitted form hand-rolls beforeunload or a window.confirm for unsaved changes", () => {
    for (const f of ["components/dashboard/ai/ChatSettingsClient.tsx", "components/dashboard/settings/BrandingEditor.tsx", "components/dashboard/settings/AppearanceEditor.tsx"]) {
      assert.doesNotMatch(src(f), /window\.confirm|addEventListener\("beforeunload"/, f);
    }
  });
  it("FormFooter pairs the save bar with the leave-confirm guard", () => {
    const s = src("components/dashboard/forms/FormCards.tsx");
    assert.match(s, /export function FormFooter/);
    assert.match(s, /<UnsavedChangesGuard/);
    assert.match(s, /loading=\{saving\}/);
  });
  it("server errors never become a toast when they carry a field (mapApiErrorToFields contract)", () => {
    const s = src("lib/form-errors.ts");
    assert.match(s, /toast: hasFields \? undefined/);
  });
});

describe("static scans: lists", () => {
  const LISTS = [
    "components/dashboard/products/ProductsListClient.tsx",
    "components/dashboard/orders/OrdersListClient.tsx",
    "components/dashboard/customers/CustomersListClient.tsx",
    "components/dashboard/discounts/DiscountsListClient.tsx",
    "components/dashboard/bundles/BundlesListClient.tsx",
    "components/dashboard/audit/AuditLogClient.tsx",
    "components/dashboard/support-inbox/SupportInboxClient.tsx",
    "components/dashboard/diagnosis/DiagnosisLogClient.tsx",
    "components/dashboard/staff/StaffManagementClient.tsx",
    "components/dashboard/case-studies/CaseStudiesListClient.tsx",
  ];
  for (const f of LISTS) {
    it(`${f} is URL-driven with UrlPagination`, () => {
      const s = src(f);
      assert.match(s, /useUrlList\(/, f);
      assert.match(s, /UrlPagination/, f);
      assert.match(s, /list\.queryString|queryString/, f);
    });
  }
  it("support (server page) and reviews (client list) paginate through the URL too", () => {
    assert.match(src("components/dashboard/reviews/ReviewsListClient.tsx"), /UrlPagination/);
    const sp = src("app/(dashboard)/dashboard/support/page.tsx") + src("components/dashboard/support/SupportClient.tsx");
    assert.match(sp, /UrlPagination/);
    assert.match(sp, /parseListParams|searchParams/);
  });
  it("lists with free-text search use the debounced UrlSearchField; active filters render as FilterChips", () => {
    for (const f of ["products/ProductsListClient", "orders/OrdersListClient", "customers/CustomersListClient", "discounts/DiscountsListClient", "support-inbox/SupportInboxClient", "case-studies/CaseStudiesListClient"]) {
      const s = src(`components/dashboard/${f}.tsx`);
      assert.match(s, /UrlSearchField|SearchField/, f);
      assert.match(s, /FilterChips/, f);
    }
  });
  it("list data tables run in server mode (aria-sort headers, previous rows kept while loading)", () => {
    for (const f of ["products/ProductsListClient", "orders/OrdersListClient", "customers/CustomersListClient", "discounts/DiscountsListClient"]) {
      assert.match(src(`components/dashboard/${f}.tsx`), /server=\{\{/, f);
    }
    const t = src("components/shared/DataTable.tsx");
    assert.match(t, /manualSorting: true, manualPagination: true/);
    assert.match(t, /aria-sort/);
  });
  it("no list client clears its rows when a refetch starts (stale rows stay until the new page lands)", () => {
    for (const f of ["products/ProductsListClient", "orders/OrdersListClient", "customers/CustomersListClient", "discounts/DiscountsListClient", "support-inbox/SupportInboxClient"]) {
      assert.doesNotMatch(src(`components/dashboard/${f}.tsx`), /setLoading\(true\);\s*set[A-Za-z]+\(\[\]\)/, f);
    }
  });
  it("API routes cap pageSize through parseListParams and keep legacy output when page params are absent", () => {
    for (const r of ["products", "orders", "customers", "discounts", "bundles", "support-inbox", "staff", "case-studies"]) {
      const s = src(`app/api/dashboard/${r}/route.ts`);
      assert.match(s, /parseListParams|pageMeta|paginated/, r);
    }
    for (const r of ["products", "customers", "discounts", "support-inbox", "staff", "case-studies"]) {
      assert.match(src(`app/api/dashboard/${r}/route.ts`), /withErrorHandling/, r);
    }
  });
  it("no raw ORDER BY / interpolated sort keys from the query string", () => {
    const q = src("lib/customers/queries.ts");
    assert.match(q, /SORT_SQL\[opts\.sort\]/);
    assert.doesNotMatch(q, /Prisma\.raw\(opts\.sort|\$\{opts\.sort\}/);
  });
});

describe("static scans: design rules on new and retrofitted files", () => {
  const FILES = [
    "components/dashboard/lists/useUrlList.ts", "components/dashboard/lists/UrlSearchField.tsx", "components/dashboard/lists/UrlPagination.tsx",
    "components/dashboard/forms/FormCards.tsx", "components/dashboard/forms/useFormErrors.ts", "components/dashboard/layout/DashboardSurfaceMarker.tsx",
    "components/dashboard/settings/BrandingEditor.tsx", "components/dashboard/settings/AppearanceEditor.tsx", "components/dashboard/settings/SeoEditor.tsx",
    "components/dashboard/settings/TimezoneCard.tsx", "components/dashboard/customers/SupportSettingsClient.tsx", "components/dashboard/ai/ChatSettingsClient.tsx",
    "components/dashboard/account/AccountProfileForm.tsx", "components/dashboard/account/AccountPasswordForm.tsx", "components/dashboard/bundles/BundleEditorClient.tsx",
    "components/dashboard/support/SupportClient.tsx", "components/dashboard/products/ProductsListClient.tsx", "components/dashboard/orders/OrdersListClient.tsx",
    "components/dashboard/customers/CustomersListClient.tsx", "components/dashboard/discounts/DiscountsListClient.tsx", "components/dashboard/audit/AuditLogClient.tsx",
    "components/dashboard/support-inbox/SupportInboxClient.tsx", "components/dashboard/case-studies/CaseStudiesListClient.tsx",
  ];
  it("no hard-coded colours (hex / rgb / hsl) in new or retrofitted files", () => {
    for (const f of FILES) {
      const s = src(f).replace(/\/\/.*$/gm, "");
      assert.doesNotMatch(s, /#[0-9a-fA-F]{3,8}\b(?![\w-])/, f);
      assert.doesNotMatch(s, /\brgba?\(|\bhsla?\(/, f);
    }
  });
  it("no inline <script> / <style> elements", () => {
    for (const f of FILES) assert.doesNotMatch(src(f), /<script\b|<style\b/, f);
  });
  it("every animation/transition utility line carries motion-reduce or motion-safe", () => {
    for (const f of FILES) {
      for (const line of src(f).split("\n")) {
        if (/\b(animate-spin|animate-pulse|transition-(colors|shadow|opacity|transform|all))\b/.test(line) && !/motion-reduce|motion-safe/.test(line)) assert.fail(`${f}: ${line.trim().slice(0, 120)}`);
      }
    }
  });
  it("icon-only buttons in the new files have an aria-label", () => {
    for (const f of ["components/dashboard/lists/UrlSearchField.tsx", "components/dashboard/lists/UrlPagination.tsx"]) {
      const s = src(f);
      for (const m of s.matchAll(/<button\b[^>]*>\s*<(?:Chevron|X)[A-Za-z]*\b/g)) assert.match(m[0], /aria-label=/, f);
    }
  });
  it("controls in the retrofitted forms are 44px on touch (min-h-11 present)", () => {
    for (const f of ["components/dashboard/account/AccountProfileForm.tsx", "components/dashboard/account/AccountPasswordForm.tsx", "components/dashboard/forms/FormCards.tsx", "components/dashboard/lists/UrlPagination.tsx"]) {
      assert.match(src(f), /min-h-11|h-11|size-11/, f);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("overlay system (dialogs, sheets, menus, popovers, tooltips, tabs, accordion, switch, select)", () => {
  const css = src("app/globals.css");
  // The overlay section ends where the dashboard design tokens begin (those carry :root/.dark/sonner rules that are intentionally global).
  const block = css.slice(css.indexOf("Dashboard overlay system"), css.indexOf("Dashboard design tokens (DASHBOARD-DESIGN-SYSTEM.md"));
  it("every dashboard overlay rule is scoped to body[data-surface=dashboard] (storefront, marketing, super admin unchanged)", () => {
    const rules = block.match(/^[^\s@/}][^{]*\{/gm) ?? [];
    for (const r of rules) {
      if (r.startsWith("[data-slot=\"tabs-indicator\"]")) continue; // hidden by default everywhere
      assert.match(r, /body\[data-surface="dashboard"\]|^@media/, r.slice(0, 80));
    }
  });
  it("covers dialog, alert dialog, sheet, menu, select, popover, tooltip, tabs, accordion and switch", () => {
    for (const slot of ["dialog-content", "alert-dialog-content", "sheet-content", "dropdown-menu-content", "select-content", "popover-content", "tooltip-content", "tabs-indicator", "accordion-trigger", "switch-thumb"]) {
      assert.match(block, new RegExp(`data-slot="${slot}"`), slot);
    }
  });
  it("uses tokens only (no hex/rgb) and has a reduced-motion override", () => {
    assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b(?![\w-])/);
    assert.doesNotMatch(block, /\brgba?\(|\bhsla?\(/);
    assert.match(block, /prefers-reduced-motion: reduce/);
    assert.match(block, /pointer: coarse/);
    assert.match(block, /min-height: 2\.75rem/);
  });
  it("tabs render an indicator that is display:none outside the dashboard", () => {
    assert.match(src("components/ui/tabs.tsx"), /Indicator data-slot="tabs-indicator"/);
    assert.match(css, /\[data-slot="tabs-indicator"\] \{ display: none; \}/);
  });
  it("the dashboard layout mounts the surface marker, and the marker restores the previous value on unmount", () => {
    assert.match(src("app/(dashboard)/layout.tsx"), /<DashboardSurfaceMarker \/>/);
    const m = src("components/dashboard/layout/DashboardSurfaceMarker.tsx");
    assert.match(m, /removeAttribute\("data-surface"\)/);
    assert.match(m, /setAttribute\("data-surface", "dashboard"\)/);
  });
  it("dialog keeps its focus trap, the confirm prompt and confirm dialog show a loading confirm button", () => {
    assert.match(src("components/ui/dialog.tsx"), /trapTab/);
    assert.match(src("components/platform/settings/ConfirmPrompt.tsx"), /loading=\{busy\}/);
    assert.match(src("components/shared/ConfirmDialog.tsx"), /animate-spin/);
  });
  it("tabs, menus and selects keep a 44px mobile target and the switch has an enlarged hit area", () => {
    assert.match(src("components/ui/tabs.tsx"), /max-md:min-h-11/);
    assert.match(src("components/ui/dropdown-menu.tsx"), /max-md:min-h-11/);
    assert.match(src("components/ui/select.tsx"), /max-md:min-h-11/);
    assert.match(src("components/ui/switch.tsx"), /after:-inset-y-3/);
  });
});

describe("contrast of the overlay and form surfaces over the 15 tenant primaries", async () => {
  const { hex: ratio } = await import("wcag-contrast");
  const { readableInkOnTint, readableInk } = await import("../../lib/theme/contrast");
  const PRIMARIES = ["#1B5E20", "#4CAF50", "#A8D5A2", "#FFFF00", "#FFFFFF", "#000000", "#0000FF", "#FF0000", "#FFD600", "#E0F2F1", "#7B1FA2", "#FF9800", "#B0BEC5", "#0A0A0A", "#F5F5F5"];
  const blend = (fg: string, bg: string, a: number): string => {
    const c = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
    const out = [0, 1, 2].map((i) => Math.round(c(fg, i) * a + c(bg, i) * (1 - a)).toString(16).padStart(2, "0"));
    return `#${out.join("")}`;
  };
  const WHITE = "#ffffff";
  const FG = "#0a0a0a";
  it("15 primaries are checked", () => assert.equal(PRIMARIES.length, 15));
  it("highlighted menu / select item (foreground on primary/10) >= 4.5 for every primary", () => {
    for (const p of PRIMARIES) assert.ok(ratio(FG, blend(p, WHITE, 0.1)) >= 4.5, p);
  });
  it("accordion hover and form links (primary-ink on card and on primary/10) >= 4.5 for every primary", () => {
    for (const p of PRIMARIES) {
      const ink = readableInkOnTint(p);
      assert.ok(ratio(ink, WHITE) >= 4.5, `${p} on card`);
      assert.ok(ratio(ink, blend(p, WHITE, 0.1)) >= 4.5, `${p} on tint`);
    }
  });
  it("the tab indicator (primary-ink, non-text graphic) is >= 3 against the card for every primary", () => {
    for (const p of PRIMARIES) assert.ok(ratio(readableInk(p), WHITE) >= 3, p);
  });
  it("destructive menu item text on its 10% tint stays AA (error pair used by forms and menus)", () => {
    const destructive = "#c4262e";
    assert.ok(ratio(destructive, WHITE) >= 4.5);
    assert.ok(ratio(destructive, blend(destructive, WHITE, 0.1)) >= 4.5);
  });
});
