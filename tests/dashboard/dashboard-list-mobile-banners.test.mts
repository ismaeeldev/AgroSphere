// Dashboard fixes: shared list error panel, mobile card views, banner strip, MFA gate redirect, breadcrumb/404 safety.
// Run: npx tsx --env-file=.env.local tests/dashboard/dashboard-list-mobile-banners.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext, PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import type { ColumnDef } from "@tanstack/react-table";
import { createRequire } from "node:module";

// Components pulled in by the MFA gate import auth.css; the CJS loader cannot parse CSS, so stub it for this test.
(createRequire(import.meta.url)("node:module") as unknown as { _extensions: Record<string, () => void> })._extensions[".css"] = () => {};

const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const wrap = (el: ReactElement, path = "/dashboard/products"): string =>
  renderToString(h(AppRouterContext.Provider, { value: router as never }, h(PathnameContext.Provider, { value: path }, h(SearchParamsContext.Provider, { value: new URLSearchParams() as never }, el)))).replace(/<!-- -->/g, "");
const ROOT = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1").replace(/%20/g, " ");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) { const f = join(dir, n); if (statSync(f).isDirectory()) walk(f, out); else out.push(f); }
  return out;
}
const rel = (f: string) => relative(ROOT, f).replace(/\\/g, "/");

describe("ListErrorPanel (A)", async () => {
  const { ListErrorPanel, classifyListError } = await import("../../components/dashboard/lists/ListErrorPanel");
  const cases: [string, unknown, number | undefined, RegExp, string][] = [
    ["network TypeError", new TypeError("Failed to fetch"), undefined, /offline/i, "offline"],
    ["401", { error: "unauthorized", message: "RAW SERVER TEXT", retryable: false }, undefined, /session has expired/i, "session"],
    ["403", { error: "insufficient_permission", message: "RAW", retryable: false }, undefined, /do not have access/i, "forbidden"],
    ["404", null, 404, /could not find/i, "notfound"],
    ["429", { error: "rate_limited", message: "RAW", retryable: true, retryAfterSeconds: 12 }, undefined, /12 seconds/, "rate"],
    ["5xx", { error: "internal_error", message: "stack at Object.<anonymous> (/srv/x.js:1:1)", retryable: false }, undefined, /our side/i, "server"],
    ["boolean", true, undefined, /Something went wrong/i, "generic"],
  ];
  for (const [name, error, status, re, kind] of cases) {
    it(`renders ${name} with specific copy, role=alert, retry, no raw text`, () => {
      assert.equal(classifyListError(error, status).kind, kind);
      const html = wrap(h(ListErrorPanel, { error, status, noun: "orders", onRetry: () => {} }));
      assert.match(html, /role="alert"/);
      assert.match(html, re);
      if (kind !== "forbidden") assert.match(html, /Try again|Sign in again/);
      assert.doesNotMatch(html, /RAW|stack at|internal_error|unauthorized/);
      assert.match(html, /text-destructive/);
      if (kind !== "forbidden") assert.match(html, /min-h-11/);
    });
  }
  it("403 hides retry; 401 links to login; request id offers Copy details", () => {
    assert.doesNotMatch(wrap(h(ListErrorPanel, { error: { error: "forbidden" }, onRetry: () => {} })), /Try again/);
    assert.match(wrap(h(ListErrorPanel, { status: 401 })), /href="\/dashboard\/login"/);
    const html = wrap(h(ListErrorPanel, { error: { error: "internal_error", requestId: "req_abc12345" }, onRetry: () => {} }));
    assert.match(html, /Copy details/);
    assert.doesNotMatch(html, /req_abc12345/);
  });
  it("retrying shows the loading state", () => {
    assert.match(wrap(h(ListErrorPanel, { error: true, onRetry: () => {}, retrying: true })), /aria-busy="true"/);
  });
  it("no dashboard list page renders its own error box", () => {
    const offenders: string[] = [];
    for (const f of walk(join(ROOT, "components/dashboard")).filter((x) => /(List|Log|Rules|Inbox|Support|Staff|Management|Reviews|Documents|Analytics|Bundles)\w*\.tsx$/.test(x))) {
      const s = readFileSync(f, "utf8");
      if (/loadError|setLoadError/.test(s) && /<Alert variant="destructive">/.test(s)) offenders.push(rel(f));
      if (/role="alert" className="flex flex-col items-start[^>]*border-destructive\/[0-9]+ bg-destructive\/5/.test(s)) offenders.push(rel(f));
    }
    assert.deepEqual(offenders, [], offenders.join(","));
    for (const f of ["bundles/BundlesListClient", "orders/OrdersListClient", "products/ProductsListClient", "customers/CustomersListClient", "invoices/InvoicesListClient", "staff/StaffManagementClient", "support/SupportClient", "support-inbox/SupportInboxClient", "audit/AuditLogView", "diagnosis/DiagnosisLogClient", "ai/ChatLogsClient", "products/ReviewsModerationTab"]) {
      assert.match(src(`components/dashboard/${f}.tsx`), /ListErrorPanel/, f);
    }
    for (const f of ["discounts/DiscountsListClient", "case-studies/CaseStudiesListClient"]) assert.match(src(`components/dashboard/${f}.tsx`), /<ListErrorPanel noun=/, f);
    assert.match(src("components/dashboard/agents/AgentsListClient.tsx"), /error=\{loadError/);
  });
  it("list error panel sits directly under the page header, before filters/table, with no duplicate header text", () => {
    for (const f of ["orders/OrdersListClient", "customers/CustomersListClient", "invoices/InvoicesListClient", "diagnosis/DiagnosisLogClient", "discounts/DiscountsListClient", "case-studies/CaseStudiesListClient"]) {
      const s = src(`components/dashboard/${f}.tsx`);
      const panel = s.indexOf("<ListErrorPanel noun=") >= 0 ? s.indexOf("<ListErrorPanel noun=") : s.indexOf("<ListErrorPanel error=");
      assert.ok(panel > s.indexOf("<PageHeader"), `${f}: panel after header`);
      assert.ok(panel < s.indexOf("<DataTable"), `${f}: panel before table`);
      assert.ok(panel < s.search(/<UrlSearchField|aria-label="Diagnosis log filters"/), `${f}: panel before filters`);
      assert.doesNotMatch(s, /could not be loaded/, f);
    }
  });
});

describe("DataTable mobile cards (B)", async () => {
  const { DataTable } = await import("../../components/dashboard/DataTable");
  const { planMobileColumns } = await import("../../components/shared/DataTableCards");
  const { Package } = await import("lucide-react");
  type R = { id: string; name: string; status: string; price: number; stock: number };
  const columns: ColumnDef<R, unknown>[] = [
    { accessorKey: "name", header: "Product", cell: ({ row }) => h("a", { href: `/p/${row.original.id}` }, row.original.name) },
    { accessorKey: "price", header: "Price", meta: { numeric: true } },
    { accessorKey: "stock", header: "Stock" },
    { accessorKey: "status", header: "Status" },
    { id: "actions", header: "Actions", cell: () => h("button", { type: "button" }, "Row menu") },
  ];
  const rows: R[] = [{ id: "a", name: "Alpha", status: "active", price: 5, stock: 2 }, { id: "b", name: "Beta", status: "draft", price: 7, stock: 0 }];
  const empty = { icon: Package, title: "Nothing yet" };
  const base = { columns, data: rows, emptyState: empty, "aria-label": "Products", getRowId: (r: R) => r.id };
  it("planMobileColumns: title, badge, fields, actions, explicit overrides", () => {
    const p = planMobileColumns([{ id: "name", header: "Name" }, { id: "price", header: "Price" }, { id: "status", header: "Status" }, { id: "actions", header: "" }]);
    assert.deepEqual([p.title, p.badges, p.fields, p.actions], ["name", ["status"], ["price"], "actions"]);
    const q = planMobileColumns([{ id: "photo", header: "P", mobile: "hidden" }, { id: "x", header: "X", mobile: "title" }, { id: "y", header: "Y", mobile: "subtitle" }, { id: "z", header: "Z", mobile: "badge" }]);
    assert.deepEqual([q.title, q.subtitle, q.badges, q.fields], ["x", ["y"], ["z"], []]);
    assert.equal(planMobileColumns(Array.from({ length: 9 }, (_, i) => ({ id: `c${i}`, header: `C${i}` }))).fields.length, 4);
  });
  it("both modes in markup with responsive classes", () => {
    const html = wrap(h(DataTable<R>, base));
    assert.match(html, /role="region"[^>]*class="[^"]*max-md:hidden/);
    assert.match(html, /<div class="md:hidden[^"]*" data-mobile-view/);
    assert.match(html, /data-mobile-cards/);
    assert.match(html, /<dt[^>]*>Price<\/dt>/);
    assert.match(html, /data-mobile-actions/);
    assert.match(html, /min-h-11/);
    assert.match(html, /Alpha/);
    assert.match(html, /data-mobile-sort/);
  });
  it("selection checkbox + select-all in card mode", () => {
    const html = wrap(h(DataTable<R>, { ...base, enableRowSelection: true }));
    assert.match(html, /Select all on this page/);
    assert.match(html, /aria-label="Select row"/);
  });
  it("loading shows card skeleton; empty and error states render in card mode", () => {
    assert.match(wrap(h(DataTable<R>, { ...base, data: [], isLoading: true })), /data-mobile-cards-skeleton/);
    assert.match(wrap(h(DataTable<R>, { ...base, data: [] })), /Nothing yet/);
    assert.match(wrap(h(DataTable<R>, { ...base, data: [], error: { onRetry: () => {} } })), /role="alert"/);
  });
  it("TableSkeleton cards renders card skeleton below md and the table at md+; routes opt in", async () => {
    const { TableSkeleton } = await import("../../components/shared/LoadingSkeleton");
    const both = wrap(h(TableSkeleton, { rows: 8, cols: 6, chips: 3, footer: true, cards: true }));
    assert.match(both, /data-mobile-cards-skeleton/);
    assert.match(both, /class="[^"]*md:hidden/);
    assert.match(both, /divide-y max-md:hidden/);
    assert.equal((both.match(/<li /g) ?? []).length, 5);
    const plain = wrap(h(TableSkeleton, { rows: 8, cols: 6 }));
    assert.doesNotMatch(plain, /data-mobile-cards-skeleton|max-md:hidden/);
    for (const r of ["products", "orders", "customers", "discounts", "bundles", "staff", "case-studies", "ai/diagnosis-log"]) {
      assert.match(src(`app/(dashboard)/dashboard/${r}/loading.tsx`), /<TableSkeleton[^>]*\bcards\b/, r);
    }
  });
  it("DataTable cold load (no rows) renders the card skeleton", () => {
    assert.match(wrap(h(DataTable<R>, { ...base, data: [], isLoading: true })), /data-mobile-cards-skeleton/);
  });
  it("product card badge is compact and quiet", () => {
    const s = src("components/dashboard/products/ProductsListClient.tsx");
    assert.match(s, /h-5 min-h-0! [^"]*text-xs[^"]*text-warning-ink/);
  });
  it("server mode keeps footer and aria-sort; opt-out keeps the plain table", () => {
    const html = wrap(h(DataTable<R>, { ...base, server: { footer: h("p", null, "SERVER-FOOTER"), sort: [], onSortChange: () => {} } }));
    assert.match(html, /SERVER-FOOTER/);
    assert.match(html, /aria-sort="none"/);
    const off = wrap(h(DataTable<R>, { ...base, mobileCards: false }));
    assert.doesNotMatch(off, /data-mobile-cards|max-md:hidden"/);
  });
  it("configured lists carry explicit card roles where the default is wrong", () => {
    assert.match(src("components/dashboard/case-studies/CaseStudiesListClient.tsx"), /mobile: "hidden"/);
    assert.match(src("components/dashboard/diagnosis/DiagnosisLogClient.tsx"), /mobile: "title"/);
    assert.match(src("components/dashboard/orders/OrdersListClient.tsx"), /mobile: "badge"/);
    assert.match(src("components/dashboard/staff/StaffManagementClient.tsx"), /mobile: "badge"/);
  });
});

describe("BannerStrip (C)", async () => {
  const { BannerStrip, orderStripMessages, stripPriority } = await import("../../components/dashboard/layout/BannerStrip");
  const { buildStripMessages } = await import("../../components/dashboard/layout/DashboardBannerSlot");
  const ann = [
    { id: "i1", title: "FYI", body: "Info body", severity: "info" as const, dismissible: true },
    { id: "c1", title: "Outage", body: "Critical body", severity: "critical" as const, dismissible: false },
  ];
  const all = () => buildStripMessages({ announcements: ann, statusUrl: "https://status.example", stripe: { hasAccount: false, detailsSubmitted: false }, demoHref: "https://x.example/get-started", lowStock: { count: 3, onDismiss() {} }, onDismissAnnouncement() {}, onDismissDemo() {} });
  it("priority: payments > critical > low stock > demo > info", () => {
    assert.deepEqual(orderStripMessages(all()).map((m) => m.key), ["payments", "a:c1", "low-stock", "demo", "a:i1"]);
    assert.ok(stripPriority({ kind: "payments", severity: "warning" }) < stripPriority({ kind: "low-stock", severity: "warning" }));
  });
  it("collapsed: top message, +N count, aria-expanded/controls, alert for payments", () => {
    const html = wrap(h(BannerStrip, { messages: all() }), "/dashboard");
    assert.match(html, /Connect your Stripe account/);
    assert.match(html, /\+4/);
    assert.match(html, /aria-expanded="false"/);
    assert.match(html, /aria-controls="[^"]+"/);
    assert.match(html, /role="alert" data-strip-summary/);
    assert.doesNotMatch(html, /md:hidden/); // the strip is used at every width now
    assert.match(html, /motion-reduce:transition-none/);
    assert.match(html, /min-h-11/);
  });
  it("non-urgent top message is role=status", () => {
    const html = wrap(h(BannerStrip, { messages: buildStripMessages({ announcements: [], lowStock: { count: 1, onDismiss() {} }, demoHref: "https://x.example/g" }) }));
    assert.match(html, /role="status" data-strip-summary/);
  });
  it("expanded: every message, link and dismiss is present", () => {
    const html = wrap(h(BannerStrip, { messages: all(), defaultOpen: true }));
    assert.match(html, /aria-expanded="true"/);
    for (const re of [/Connect your Stripe account/, /Critical body/, /products? (is|are) running low on stock/, /AgroSphere demo/, /Info body/, /href="\/api\/dashboard\/billing\/stripe\/connect"/, /href="\/dashboard\/products\?stock=low_stock"/, /href="https:\/\/x\.example\/get-started"/, /href="https:\/\/status\.example"/, /Dismiss low stock alert/, /Dismiss demo notice/, /Dismiss announcement: FYI/]) assert.match(html, re);
    assert.doesNotMatch(html, /Dismiss announcement: Outage/);
  });
  it("expanded: header row says All notices and the top message appears exactly once", () => {
    const html = wrap(h(BannerStrip, { messages: all(), defaultOpen: true }));
    assert.match(html, /All notices \(5\)/);
    assert.equal(html.split("Connect your Stripe account").length - 1, 1);
    assert.match(html, /aria-controls="([^"]+)"/);
    assert.doesNotMatch(html, /role="alert" data-strip-summary/);
  });
  it("collapsed list is inert; single message has no toggle but keeps CTA and dismiss", () => {
    assert.match(wrap(h(BannerStrip, { messages: all() })), /inert/);
    const one = wrap(h(BannerStrip, { messages: buildStripMessages({ announcements: [], lowStock: { count: 2, onDismiss() {} } }) }));
    assert.doesNotMatch(one, /aria-expanded/);
    assert.match(one, /Review low stock/);
    assert.match(one, /Dismiss low stock alert/);
  });
  it("no messages renders nothing; no inline style/script", () => {
    assert.equal(wrap(h(BannerStrip, { messages: [] })), "");
    assert.doesNotMatch(wrap(h(BannerStrip, { messages: all(), defaultOpen: true })), /<style|<script| style=/);
  });
  it("layout wires the slot into the Suspense fallback (no layout shift) and drops the stacked banners", () => {
    const l = src("app/(dashboard)/layout.tsx");
    assert.match(l, /fallback=\{<DashboardBannerSlot/);
    assert.doesNotMatch(l, /<DemoDisclosureBanner|<StripeOnboardingBanner/);
  });
});

describe("MFA gate redirect (D)", async () => {
  const { guardErrorTarget } = await import("../../lib/dashboard-page-redirect");
  const { mfaRequiredUrl, safeDashboardReturnTo, postEnrolmentLoginUrl } = await import("../../lib/dashboard-login-redirect");
  const { requireMfa } = await import("../../lib/guards/require-mfa");
  const { GuardError } = await import("../../lib/guards/types");
  const owner = { user: { id: "u1", tenantId: "t1", roles: ["tenant_owner"] } } as never;
  it("enrolled owner passes; unenrolled owner gets mfa_required", async () => {
    await requireMfa(owner, "dashboard-billing", true);
    await assert.rejects(() => requireMfa(owner, "dashboard-billing", false), (e: unknown) => e instanceof GuardError && e.type === "mfa_required");
    await requireMfa(owner, undefined, false);
  });
  it("redirect target is the enrolment prompt with returnTo; MFA is still required", () => {
    assert.equal(guardErrorTarget("mfa_required", "/dashboard/billing"), "/dashboard/mfa-required?returnTo=%2Fdashboard%2Fbilling");
    assert.equal(guardErrorTarget("mfa_required", null), "/dashboard/mfa-required");
    assert.equal(guardErrorTarget("mfa_required", "//evil.example"), "/dashboard/mfa-required");
  });
  it("returnTo is validated", () => {
    for (const bad of ["https://evil.example", "//evil", "/dashboard/login", "/dashboard/mfa-required", "/x", "/dashboard/a\\b", "", null]) assert.equal(safeDashboardReturnTo(bad as never), null);
    assert.equal(safeDashboardReturnTo("/dashboard/billing"), "/dashboard/billing");
    assert.equal(mfaRequiredUrl("/dashboard/billing"), "/dashboard/mfa-required?returnTo=%2Fdashboard%2Fbilling");
    assert.equal(postEnrolmentLoginUrl("/dashboard/billing"), "/dashboard/login?notice=mfa_updated&returnTo=%2Fdashboard%2Fbilling");
    assert.equal(postEnrolmentLoginUrl("//evil"), "/dashboard/login?notice=mfa_updated");
  });
  it("prompt page renders the explanation and enrolment, preserving returnTo", async () => {
    const { MfaRequiredView } = await import("../../components/dashboard/account/MfaRequiredView");
    const html = wrap(h(MfaRequiredView, { returnTo: "/dashboard/billing", mfaEnabled: false }), "/dashboard/mfa-required");
    assert.match(html, /Two-step verification needed/);
    assert.match(html, /Billing controls payments and your subscription/);
    assert.match(html, /Account page/);
    assert.match(wrap(h(MfaRequiredView, { returnTo: null, mfaEnabled: true })), /Two-step verification is on/);
  });
  it("billing page still hard-gates on MFA", () => {
    assert.match(src("app/(dashboard)/dashboard/billing/page.tsx"), /guardDashboardRoute\(\["tenant_owner"\][^)]*"dashboard-billing"/);
  });
});

describe("Breadcrumb and 404 never echo the URL (E)", async () => {
  const { buildDashboardCrumbs } = await import("../../components/dashboard/layout/DashboardBreadcrumb");
  const { DashboardNotFoundView } = await import("../../components/dashboard/layout/DashboardNotFoundView");
  const { getVisibleNavSections } = await import("../../lib/dashboard-nav");
  const hostile = ["<script>alert(1)</script>", "../../..", "a".repeat(5000), "%E2%82%AC-%C3%BC-‮-中文", "%3Cscript%3E", "..%2F..%2Fetc"];
  const sections = getVisibleNavSections(["tenant_owner"], "business");
  it("unknown segments become 'Page not found', never the raw slug", () => {
    for (const s of hostile) for (const path of [`/dashboard/${s}`, `/dashboard/orders/${s}`, `/dashboard/products/${s}/edit`, `/dashboard/zzz/${s}`]) {
      const crumbs = buildDashboardCrumbs(path, sections);
      const labels = crumbs.map((c) => c.label).join("|");
      assert.ok(!labels.includes(s) && !labels.includes("script") && !labels.includes("aaaa"), `${path} leaked`);
      assert.equal(crumbs.every((c) => !c.href || !c.href.includes(s)), true);
    }
    assert.equal(buildDashboardCrumbs("/dashboard/nope", sections).at(-1)?.label, "Page not found");
  });
  it("known routes and id detail pages keep friendly labels", () => {
    assert.deepEqual(buildDashboardCrumbs("/dashboard/orders", sections).map((c) => c.label), ["Dashboard", "Orders"]);
    assert.equal(buildDashboardCrumbs("/dashboard/orders/cmabcdefghijklmnopqrstuv", sections).at(-1)?.label, "Order QRSTUV");
    assert.equal(buildDashboardCrumbs("/dashboard/products/new", sections).at(-1)?.label, "New product");
    // Edit pages collapse the id + "edit" into one label; settings sub-pages use their <h1> title.
    assert.deepEqual(buildDashboardCrumbs("/dashboard/products/cmabcdefghijklmnopqrstuv/edit", sections).map((c) => c.label), ["Dashboard", "Products", "Edit product"]);
    assert.equal(buildDashboardCrumbs("/dashboard/bundles/cmabcdefghijklmnopqrstuv/edit", sections).at(-1)?.label, "Edit bundle");
    assert.equal(buildDashboardCrumbs("/dashboard/settings/branding", sections).at(-1)?.label, "Brand and theme");
    assert.equal(buildDashboardCrumbs("/dashboard/settings/content", sections).at(-1)?.label, "Page content");
    assert.equal(buildDashboardCrumbs("/dashboard/settings/support", sections).at(-1)?.label, "Store and support");
    assert.equal(buildDashboardCrumbs("/dashboard/ai/chat-logs", sections).at(-1)?.label, "Chat Logs");
  });
  it("404 view: message, Home + accessible sections, search hint, no URL echo", () => {
    const html = wrap(h(DashboardNotFoundView, { sections }));
    assert.match(html, /We couldn(&#x27;|')t find that page/);
    assert.match(html, /Dashboard home/);
    assert.match(html, /href="\/dashboard\/orders"/);
    assert.match(html, /Ctrl K/);
    const limited = wrap(h(DashboardNotFoundView, { sections: getVisibleNavSections(["content_manager"], "startup") }));
    assert.doesNotMatch(limited, /href="\/dashboard\/orders"|href="\/dashboard\/finance"/);
    assert.doesNotMatch(src("app/(dashboard)/not-found.tsx"), /x-pathname/);
  });
});
