// Dashboard design system, code level: shared components in every state (renderToString), interaction-state scans,
// route coverage (loading.tsx / shared table / mutation feedback) and notification helpers.
// Run: npx tsx --env-file=.env.local tests/dashboard/dashboard-system.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { hex as ratio } from "wcag-contrast";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext, PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import type { ColumnDef } from "@tanstack/react-table";

const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const wrap = (el: ReactElement, path = "/dashboard/products"): string =>
  renderToString(h(AppRouterContext.Provider, { value: router as never }, h(PathnameContext.Provider, { value: path }, h(SearchParamsContext.Provider, { value: new URLSearchParams() as never }, el)))).replace(/<!-- -->/g, "");
const ROOT = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1").replace(/%20/g, " ");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const f = join(dir, n);
    if (statSync(f).isDirectory()) walk(f, out);
    else out.push(f);
  }
  return out;
}
const rel = (f: string) => relative(ROOT, f).replace(/\\/g, "/");

type Row = { id: string; name: string; qty: number };
const columns: ColumnDef<Row, unknown>[] = [
  { accessorKey: "name", header: "Name" },
  { accessorKey: "qty", header: "Quantity", meta: { numeric: true } },
];
const rows: Row[] = Array.from({ length: 12 }, (_, i) => ({ id: `r${i}`, name: `Item ${i}`, qty: i }));
const empty = { icon: (await import("lucide-react")).Package, title: "No items yet", description: "Add your first item.", action: { label: "Add item", href: "/x" } };

describe("DataTable states (dashboard flavour)", async () => {
  const { DataTable } = await import("../../components/dashboard/DataTable");
  it("populated with 12 rows: toolbar (density + columns), sticky header, aria-sort, rich pagination", () => {
    const html = wrap(h(DataTable<Row>, { columns, data: rows, emptyState: empty, "aria-label": "Items", pageSize: 10 }));
    assert.match(html, /role="group" aria-label="Row density"/);
    assert.match(html, /aria-pressed="true"/);
    assert.match(html, /Columns/);
    assert.match(html, /aria-sort="none"/);
    assert.match(html, /sticky top-0/);
    assert.match(html, /aria-label="Next page"/);
    assert.match(html, /1-10 of 12/);
    assert.match(html, /Page 1 of 2/);
  });
  it("few rows: no toolbar noise", () => {
    const html = wrap(h(DataTable<Row>, { columns, data: rows.slice(0, 3), emptyState: empty }));
    assert.doesNotMatch(html, /Row density/);
  });
  it("saved-empty vs filtered-empty vs error vs loading are distinct", () => {
    assert.match(wrap(h(DataTable<Row>, { columns, data: [], emptyState: empty })), /No items yet/);
    const filtered = wrap(h(DataTable<Row>, { columns, data: [], emptyState: empty, isFiltered: true, onClearFilters: () => {} }));
    assert.match(filtered, /No results match your filters/);
    assert.match(filtered, /Clear filters/);
    assert.doesNotMatch(filtered, /No items yet/);
    const err = wrap(h(DataTable<Row>, { columns, data: [], emptyState: empty, error: { onRetry: () => {} } }));
    assert.match(err, /role="alert"/);
    assert.match(err, /Try again/);
    assert.match(wrap(h(DataTable<Row>, { columns, data: rows, emptyState: empty, isLoading: true })), /aria-busy="true"/);
  });
  it("bulk bar only with bulkActions + selection support; selection column labelled", () => {
    const html = wrap(h(DataTable<Row>, { columns, data: rows, emptyState: empty, enableRowSelection: true, bulkActions: () => h("span", null, "act") }));
    assert.match(html, /aria-label="Select all rows"/);
    assert.doesNotMatch(html, /Bulk actions/); // nothing selected yet
    const s = src("components/shared/DataTable.tsx");
    assert.match(s, /aria-label="Bulk actions"/);
    assert.match(s, /Clear selection/);
  });
});

describe("List components", async () => {
  const P = await import("../../components/dashboard/lists/UrlPagination");
  it("range text, clamping and URL param parsing (caps respected)", () => {
    assert.equal(P.rangeText(1, 25, 312), "1-25 of 312");
    assert.equal(P.rangeText(13, 25, 312), "301-312 of 312");
    assert.equal(P.rangeText(1, 25, 0), "0 results");
    assert.equal(P.clampPage(99, 4), 4);
    assert.equal(P.clampPage(-3, 4), 1);
    assert.equal(P.clampPage(Number.NaN, 4), 1);
    assert.deepEqual(P.parsePageParams(new URLSearchParams("page=3&pageSize=50")), { page: 3, pageSize: 50 });
    assert.deepEqual(P.parsePageParams(new URLSearchParams("page=abc&pageSize=100000")), { page: 1, pageSize: 25 });
    assert.ok(P.MAX_PAGE_SIZE <= 100 && Math.max(...P.PAGE_SIZES) <= 100);
  });
  it("pagination view: first/prev/next/last labelled, disabled at the ends, pending state, page-size select labelled", () => {
    const first = wrap(h(P.PaginationView, { page: 1, pageSize: 25, total: 312, onPage: () => {}, onPageSize: () => {} }));
    assert.match(first, /1-25 of 312/);
    for (const l of ["First page", "Previous page", "Next page", "Last page"]) assert.ok(first.includes(`aria-label="${l}"`), l);
    assert.match(first, /aria-label="First page"[^>]*disabled|disabled=""[^>]*aria-label="First page"/);
    assert.match(first, /<label[^>]*>Rows/);
    const pending = wrap(h(P.PaginationView, { page: 2, pageSize: 25, total: 312, pending: true, onPage: () => {}, onPageSize: () => {} }));
    assert.match(pending, /Loading/);
    assert.match(wrap(h(P.PaginationView, { page: 13, pageSize: 25, total: 312, onPage: () => {}, onPageSize: () => {} })), /Page 13 of 13/);
  });
  it("filter chips: removable with named buttons; none renders nothing", async () => {
    const { FilterChips } = await import("../../components/dashboard/lists/FilterChips");
    assert.equal(wrap(h(FilterChips, { chips: [], onRemove: () => {} })), "");
    const html = wrap(h(FilterChips, { chips: [{ key: "s", label: "Status", value: "Open" }, { key: "q", label: "Search", value: "urea" }], onRemove: () => {}, onClearAll: () => {} }));
    assert.match(html, /aria-label="Remove filter Status: Open"/);
    assert.match(html, /Clear all/);
  });
  it("search field: labelled, searchable role, clear button only with a value", async () => {
    const { SearchField } = await import("../../components/dashboard/lists/SearchField");
    const a = wrap(h(SearchField, { label: "Search orders", value: "", onChange: () => {} }));
    assert.match(a, /role="search"/);
    assert.match(a, /<label[^>]*>Search orders<\/label>/);
    assert.doesNotMatch(a, /Clear search/);
    const b = wrap(h(SearchField, { label: "Search orders", value: "x", onChange: () => {}, busy: true }));
    assert.match(b, /aria-label="Clear search"/);
    assert.match(b, /animate-spin/);
    assert.match(b, /motion-reduce:animate-none/);
  });
  it("copy button: labelled, 44px, motion-safe", async () => {
    const { CopyButton } = await import("../../components/dashboard/lists/CopyButton");
    const html = wrap(h(CopyButton, { value: "abc", label: "Copy link" }));
    assert.match(html, /Copy link/);
    assert.match(html, /min-h-11/);
    assert.match(html, /motion-reduce:transition-none/);
  });
});

describe("Button loading state", async () => {
  const { Button } = await import("../../components/ui/button");
  it("loading keeps width (invisible label + overlaid spinner), disabled, aria-busy", () => {
    const html = wrap(h(Button as never, { loading: true }, "Save"));
    assert.match(html, /aria-busy="true"/);
    assert.match(html, /disabled/);
    assert.match(html, /class="invisible[^"]*"[^>]*>Save/);
    assert.match(html, /animate-spin motion-reduce:animate-none/);
    assert.doesNotMatch(wrap(h(Button as never, null, "Save")), /aria-busy="/);
  });
});

describe("Forms, header, notifications", async () => {
  it("sticky save bar states: clean, dirty, saving, error", async () => {
    const { StickySaveBar, FormSectionCard, FieldError } = await import("../../components/dashboard/forms/FormCards");
    const clean = wrap(h(StickySaveBar, { dirty: false, saving: false }));
    assert.match(clean, /All changes saved\./);
    assert.match(clean, /<button[^>]*type="submit"[^>]*disabled/);
    assert.match(wrap(h(StickySaveBar, { dirty: true, saving: false, onDiscard: () => {} })), /You have unsaved changes\./);
    const saving = wrap(h(StickySaveBar, { dirty: true, saving: true }));
    assert.match(saving, /aria-busy="true"/);
    assert.match(saving, /Saving\.\.\./);
    assert.match(wrap(h(StickySaveBar, { dirty: true, saving: false, error: "Name is required." })), /text-destructive[^>]*>Name is required\./);
    assert.match(wrap(h(StickySaveBar, { dirty: true, saving: false })), /role="status" aria-live="polite"/);
    const card = wrap(h(FormSectionCard as never, { id: "pricing", title: "Pricing", description: "Set prices" }, h("p", null, "x")));
    assert.match(card, /aria-labelledby="pricing-heading"/);
    assert.match(wrap(h(FieldError, { id: "e", message: "Bad" })), /role="alert"/);
    assert.equal(wrap(h(FieldError, { id: "e", message: null })), "");
  });
  it("dashboard PageHeader: title, description, actions, breadcrumbs, hairline", async () => {
    const { PageHeader } = await import("../../components/dashboard/PageHeader");
    const html = wrap(h(PageHeader, { title: "Products", description: "Your catalog", actions: h("a", { href: "/x" }, "Add"), breadcrumbs: [{ label: "Dashboard", href: "/dashboard" }, { label: "Catalog", href: "/dashboard/c" }, { label: "Products" }] }));
    assert.match(html, /<h1[^>]*>Products<\/h1>/);
    assert.match(html, /h-px/);
    assert.match(html, /aria-label="Breadcrumb"/);
    assert.match(html, /aria-current="page"/);
  });
  it("notifications menu: unread badge, accessible name states the number, read items not bold", async () => {
    const { NotificationsMenu, notificationsLabel } = await import("../../components/dashboard/layout/NotificationsMenu");
    const items = [
      { key: "pending" as const, label: "Open orders", count: 4, href: "/dashboard/orders", fingerprint: "4", unread: true },
      { key: "lowStock" as const, label: "Low-stock products", count: 2, href: "/dashboard/products?stock=low_stock", fingerprint: "2", unread: false },
    ];
    const html = wrap(h(NotificationsMenu, { items }));
    assert.match(html, /aria-label="Notifications, 1 item need attention"/);
    assert.match(html, /aria-hidden="true"[^>]*>1<\/span>/);
    assert.equal(wrap(h(NotificationsMenu, { items: [] })), "");
    assert.equal(notificationsLabel(0), "Notifications, nothing new");
    assert.match(notificationsLabel(3), /3 items need attention/);
  });
  it("notification gating by role/plan mirrors nav and widget roles", async () => {
    const { notificationKeysFor } = await import("../../lib/dashboard-notifications");
    assert.deepEqual(notificationKeysFor(["order_manager"], "standard").sort(), ["messages", "pending", "tickets"].sort());
    const owner = notificationKeysFor(["tenant_owner"], "business");
    for (const k of ["pending", "lowStock", "disputes", "tickets", "reviews", "messages", "payments", "aiCap"]) assert.ok(owner.includes(k as never), k);
    assert.ok(!notificationKeysFor(["tenant_owner"], "startup").includes("aiCap"));
    assert.ok(!notificationKeysFor(["content_manager"], "business").includes("pending"));
    assert.ok(!notificationKeysFor(["finance_manager"], "business").includes("payments"));
  });
  it("notification read helpers are pure and total", async () => {
    const S = await import("../../lib/dashboard-notifications-shared");
    assert.equal(S.fingerprintFor("aiCap", 87), "80");
    assert.equal(S.fingerprintFor("pending", 7), "7");
    const items = S.buildItems({ pending: 3, aiCap: 85 }, new Map([["pending", "3"]]));
    assert.deepEqual(items.map((i) => [i.key, i.unread]), [["pending", false], ["aiCap", true]]);
  });
});

describe("Interaction-state and route coverage scans", () => {
  const dash = walk(join(ROOT, "components/dashboard")).filter((f) => f.endsWith(".tsx"));
  const pages = walk(join(ROOT, "app/(dashboard)/dashboard")).filter((f) => f.endsWith("page.tsx"));

  it("every non-alias dashboard page has its own loading.tsx", () => {
    const missing: string[] = [];
    for (const p of pages) {
      const s = readFileSync(p, "utf8");
      const alias = /redirect\(/.test(s) && s.split("\n").length < 16;
      const notFoundOnly = /notFound\(\)/.test(s) && s.split("\n").length < 10;
      if (alias || notFoundOnly) continue;
      if (!existsSync(join(p, "..", "loading.tsx"))) missing.push(rel(p));
    }
    assert.deepEqual(missing, []);
  });

  it("every loading.tsx is an accessible status region with reduced-motion-safe fade", () => {
    for (const f of walk(join(ROOT, "app/(dashboard)/dashboard")).filter((x) => x.endsWith("loading.tsx"))) {
      const s = readFileSync(f, "utf8");
      if (/Skeleton/.test(s) && !/role="status"/.test(s)) continue; // delegates to a shared skeleton component
      assert.match(s, /role="status"/, rel(f));
      assert.match(s, /aria-busy="true"/, rel(f));
      if (/animate-in/.test(s)) assert.match(s, /motion-reduce:animate-none/, rel(f));
    }
  });

  it("list components use the shared dashboard DataTable, never the raw shared one", () => {
    const offenders = dash.filter((f) => rel(f) !== "components/dashboard/DataTable.tsx" && /from "@\/components\/shared\/DataTable"/.test(readFileSync(f, "utf8"))).map(rel);
    assert.deepEqual(offenders, []);
  });

  it("dashboard pages use the dashboard PageHeader", () => {
    const offenders = [...pages, ...dash].filter((f) => rel(f) !== "components/dashboard/PageHeader.tsx" && /from "@\/components\/shared\/PageHeader"/.test(readFileSync(f, "utf8"))).map(rel);
    assert.deepEqual(offenders, []);
  });

  it("every dashboard client file that mutates over fetch gives feedback (toast or inline error)", () => {
    const offenders: string[] = [];
    for (const f of dash) {
      const s = readFileSync(f, "utf8");
      if (!/method:\s*"(POST|PATCH|PUT|DELETE)"/.test(s)) continue;
      if (!/toast[.(]|role="alert"|setError|FormError|errors\[|setFieldErrors|useToast|sonner/.test(s)) offenders.push(rel(f));
    }
    assert.deepEqual(offenders, []);
  });

  it("submit buttons in mutating dashboard forms have pending/disabled handling", () => {
    const offenders: string[] = [];
    for (const f of dash) {
      const s = readFileSync(f, "utf8");
      if (!/method:\s*"(POST|PATCH|PUT|DELETE)"/.test(s)) continue;
      for (const m of s.matchAll(/<Button\b[^>]*type="submit"[^>]*>/g)) {
        if (!/disabled=|loading=|aria-busy/.test(m[0])) offenders.push(`${rel(f)}: ${m[0].slice(0, 90)}`);
      }
    }
    assert.deepEqual(offenders, []);
  });

  it("button base has hover, press, focus-visible and disabled styles", () => {
    const v = src("components/ui/button-variants.ts");
    assert.match(v, /hover:/);
    assert.match(v, /active:/);
    assert.match(v, /focus-visible:/);
    assert.match(v, /disabled:/);
    assert.match(v, /motion-reduce|motion-safe/);
  });

  it("toasts: our own toaster is mounted once, and the toast API offers success, error, info, warning, loading and promise", () => {
    const t = src("context/ToastProvider.tsx");
    assert.match(t, /<AppToaster /);
    assert.doesNotMatch(t, /sileo|sonner/);
    const a = src("lib/toast.tsx");
    for (const v of ["success", "error", "info", "warning", "loading", "promise", "dismiss"]) assert.match(a, new RegExp(`${v}[:,]`));
  });

  it("confirm dialog has a loading confirm button and cancel locked while pending", () => {
    const s = src("components/shared/ConfirmDialog.tsx");
    assert.match(s, /pendingLabel/);
    assert.match(s, /disabled=\{pending\}/);
    assert.match(s, /animate-spin/);
  });

  it("route progress bar is mounted in the dashboard layout; offline banner in the root layout", () => {
    assert.match(src("app/(dashboard)/layout.tsx"), /<RouteProgress \/>/);
    assert.match(src("app/layout.tsx"), /OfflineBanner/);
  });

  it("new components: no hard-coded colours, no inline script/style, motion-reduce on animations", () => {
    const files = [
      "components/dashboard/DataTable.tsx", "components/dashboard/PageHeader.tsx", "components/dashboard/lists/UrlPagination.tsx",
      "components/dashboard/lists/FilterChips.tsx", "components/dashboard/lists/SearchField.tsx", "components/dashboard/lists/CopyButton.tsx",
      "components/dashboard/forms/FormCards.tsx", "components/dashboard/layout/NotificationsMenu.tsx", "components/dashboard/layout/DashboardNotifications.tsx",
      "components/shared/DataTable.tsx", "components/ui/button.tsx", "hooks/shared/useOptimisticAction.ts",
    ];
    for (const f of files) {
      const s = src(f);
      assert.doesNotMatch(s, /#[0-9a-fA-F]{3,8}\b(?![\w-])/, f);
      assert.doesNotMatch(s, /\brgba?\(|\bhsla?\(/, f);
      assert.doesNotMatch(s, /<script\b|<style\b/, f);
      for (const line of s.split("\n")) {
        if (/\b(animate-spin|animate-pulse|transition-(colors|shadow|opacity|transform))\b/.test(line) && !/motion-reduce|motion-safe/.test(line)) assert.fail(`${f}: ${line.trim().slice(0, 110)}`);
      }
    }
  });

  it("icon-only controls in the new components carry an accessible name; touch targets are 44px on mobile", () => {
    for (const f of ["components/dashboard/lists/UrlPagination.tsx", "components/dashboard/lists/FilterChips.tsx", "components/dashboard/layout/NotificationsMenu.tsx"]) {
      const s = src(f);
      assert.match(s, /aria-label/, f);
      assert.match(s, /min-h-11|size-11|min-w-11/, f);
    }
  });
});

describe("Optimistic action hook (static contract)", () => {
  it("applies immediately, rolls back and toasts on failure, ignores stale responses", () => {
    const s = src("hooks/shared/useOptimisticAction.ts");
    assert.match(s, /setValue\(next\)/);
    assert.match(s, /setValue\(previous\)/);
    assert.match(s, /toast\.error/);
    assert.match(s, /version\.current === mine/);
    assert.match(s, /useTransition/);
  });
});

describe("Contrast of the new surfaces across tenant primaries", async () => {
  const { readableInkOnTint } = await import("../../lib/theme/contrast");
  const blend = (fg: string, bg: string, a: number) => {
    const n = (x: string, i: number) => parseInt(x.slice(i, i + 2), 16);
    return `#${[1, 3, 5].map((i) => Math.round(n(fg, i) * a + n(bg, i) * (1 - a)).toString(16).padStart(2, "0")).join("")}`;
  };
  const PRIMARIES = ["#1B5E20", "#4CAF50", "#A8D5A2", "#FFFF00", "#FFFFFF", "#000000", "#0000FF", "#FF0000", "#FFD600", "#E0F2F1", "#7B1FA2", "#FF9800", "#B0BEC5", "#0A0A0A", "#F5F5F5"];
  it("primary-ink on toolbar/bulk-bar tints (primary/10, muted/20) and on the notification badge text pair", () => {
    for (const p of PRIMARIES) {
      const ink = readableInkOnTint(p);
      for (const surf of [blend(p, "#ffffff", 0.1), blend("#f5f5f5", "#ffffff", 0.2), "#ffffff", "#f5f5f5"]) {
        assert.ok(ratio(ink, surf) >= 4.5, `${p} ink ${ink} on ${surf}: ${ratio(ink, surf).toFixed(2)}`);
      }
    }
  });
  it("badge pair (primary background with the generated foreground) clears 4.5 for every primary", async () => {
    const { readableForeground } = await import("../../lib/theme/contrast");
    for (const p of PRIMARIES) assert.ok(ratio(readableForeground(p), p) >= 4.5, p);
  });
});

describe("Server-first first page + list query contract", async () => {
  const lib = await import("../../lib/dashboard-list-params");
  const pf = await import("../../lib/dashboard/prefetch-list");
  it("server and client build the same query string (so seeded data is only used when it applies)", () => {
    const sp = new URLSearchParams("category=c1&stock=low_stock&q=%20urea%20&page=2&sort=price&dir=asc&status=active&junk=1");
    const opts = { sorts: ["name", "price", "stock"], statuses: ["active", "inactive", "archived"], defaultSort: null } as const;
    const server = pf.listQueryFor(sp, opts, ["category", "stock", "regulatory"]);
    const parsed = lib.parseListParams(sp, { defaultPageSize: lib.LIST_DEFAULT_PAGE_SIZE, ...opts });
    assert.equal(server, lib.buildListQueryString(parsed, { category: "c1", stock: "low_stock", regulatory: "" }));
    assert.equal(server, "page=2&pageSize=25&q=urea&sort=price&dir=asc&status=active&category=c1&stock=low_stock");
    assert.equal(pf.listQueryFor(new URLSearchParams(""), opts), "page=1&pageSize=25");
    assert.match(pf.listQueryFor(new URLSearchParams("pageSize=100000"), opts), /pageSize=100/); // 14.8 cap
    assert.deepEqual([...pf.toSearchParams({ a: "1", b: ["2", "3"], c: undefined }).entries()], [["a", "1"], ["b", "2"]]);
  });
  it("products, orders and customers pages prefetch the first page and their clients seed state and skip the first fetch", () => {
    for (const [page, client, route] of [
      ["app/(dashboard)/dashboard/products/page.tsx", "components/dashboard/products/ProductsListClient.tsx", "api/dashboard/products/route"],
      ["app/(dashboard)/dashboard/orders/page.tsx", "components/dashboard/orders/OrdersListClient.tsx", "api/dashboard/orders/route"],
      ["app/(dashboard)/dashboard/customers/page.tsx", "components/dashboard/customers/CustomersListClient.tsx", "api/dashboard/customers/route"],
    ] as const) {
      const p = src(page);
      assert.match(p, /prefetchList\(/, page);
      assert.ok(p.includes(route), page);
      const c = src(client);
      assert.match(c, /initial\.query === list\.queryString/, client);
      assert.match(c, /skipFirstFetch/, client);
      assert.match(c, /useState\(!seed\)/, client);
    }
  });
  it("prefetch failure falls back to the client fetch (returns null, never throws)", () => {
    assert.match(src("lib/dashboard/prefetch-list.ts"), /catch \{\s*return null;/);
    assert.match(src("lib/dashboard/prefetch-list.ts"), /if \(!res\.ok\) return null/);
  });
  it("products list API collapses the status counts and tenant default into one statement", () => {
    const r = src("app/api/dashboard/products/route.ts");
    assert.match(r, /FILTER \(WHERE/);
    assert.doesNotMatch(r, /tx\.product\.count\(\{ where: \{ tenantId, archivedAt: null, isActive: true \} \}\)/);
  });
  it("products list uses the shared row menu (rowActions) instead of a bespoke sticky actions column", () => {
    const f = src("components/dashboard/products/ProductsListClient.tsx");
    assert.match(f, /rowActions={rowActions}/);
    assert.match(f, /exportAll={{/);
    assert.doesNotMatch(f, /id: "actions"/);
  });
});

describe("likeLiteral (search wildcard escaping)", async () => {
  const { likeLiteral } = await import("../../lib/dashboard-list-params");
  it("escapes % _ and backslash with a backslash, never a template literal", () => {
    assert.equal(likeLiteral("50%_off"), "50\\%\\_off");
    assert.equal(likeLiteral("a\\b"), "a\\\\b");
    assert.equal(likeLiteral("plain"), "plain");
  });
});
