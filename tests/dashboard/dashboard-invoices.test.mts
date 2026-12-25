// Invoice register (/dashboard/invoices) and the LIKE-literal fix: pure + static + SSR checks, no DB.
// Run: npx tsx --env-file=.env.local tests/dashboard/dashboard-invoices.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { buildInvoiceListWhere, parseInvoiceNumberQuery, INVOICE_SORTS, INVOICE_STATUSES } from "../../lib/orders/invoice-list";
import { likeLiteral, parseListParams } from "../../lib/dashboard-list-params";
import { formatInvoiceNumber } from "../../lib/orders/invoice-number";
import { getVisibleNavSections, NAV_MIN_PLAN } from "../../lib/dashboard-nav";
import { getLockedNavSections } from "../../lib/dashboard-nav-locked";
import { groupNavSections, NAV_ICONS } from "../../components/dashboard/layout/nav-icons";

const root = process.cwd();
const src = (p: string) => readFileSync(path.join(root, p), "utf8");
const sp = (q: string) => new URLSearchParams(q);

describe("invoice number parsing and formatting", () => {
  it("accepts every spelling of an invoice number and rejects the rest", () => {
    for (const q of ["INV-000012", "inv12", "12", "000012", " 12 "]) assert.equal(parseInvoiceNumberQuery(q), 12, q);
    for (const q of ["", "abc", "12a", "-1", "0", "1234567890", "INV-", "1.5"]) assert.equal(parseInvoiceNumberQuery(q), null, q);
  });
  it("formatInvoiceNumber is shared with the PDF module", () => {
    assert.equal(formatInvoiceNumber(7), "INV-000007");
    assert.match(src("lib/orders/invoice-pdf.ts"), /export \{ formatInvoiceNumber \}/);
  });
});

describe("invoice list where-builder", () => {
  const lp = (q = "", status: string | null = null) => ({ q, status });
  it("always scopes to the tenant and excludes unpaid orders", () => {
    const r = buildInvoiceListWhere("t1", lp(), sp(""));
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.where.tenantId, "t1");
    const json = JSON.stringify(r.where);
    assert.match(json, /"notIn":\["pending","payment_failed"\]/);
    assert.match(json, /"cancelled"/);
  });
  it("rejects inverted and malformed dates without touching the DB", () => {
    for (const q of ["from=2026-13-40", "to=nope", "from=2026-02-02&to=2026-01-01"]) assert.equal(buildInvoiceListWhere("t1", lp(), sp(q)).ok, false, q);
    assert.equal(buildInvoiceListWhere("t1", lp(), sp("from=2026-01-01&to=2026-01-31")).ok, true);
  });
  it("search ORs name, email, invoice number and order suffix; wildcards stay literal", () => {
    const r = buildInvoiceListWhere("t1", lp("INV-000012"), sp(""));
    assert.ok(r.ok);
    if (r.ok) assert.match(JSON.stringify(r.where), /"invoiceNumber":12/);
    const w = buildInvoiceListWhere("t1", lp("50%_off"), sp(""));
    assert.ok(w.ok);
    if (w.ok) assert.match(JSON.stringify(w.where), /50\\\\%\\\\_off/);
  });
  it("sort and status whitelists come from the module, never from the request", () => {
    assert.deepEqual([...INVOICE_SORTS], ["invoiceNumber", "createdAt", "total", "tax", "customerName"]);
    assert.deepEqual([...INVOICE_STATUSES], ["paid", "refunded", "disputed"]);
    const p = parseListParams(sp("sort=id;DROP&status=x&dir=desc;--&page=2"), { sorts: INVOICE_SORTS, statuses: INVOICE_STATUSES, defaultSort: "createdAt" });
    assert.equal(p.sort, "createdAt");
    assert.equal(p.status, null);
    assert.equal(p.dir, "desc");
  });
});

describe("likeLiteral", () => {
  it("escapes backslash, percent and underscore", () => {
    assert.equal(likeLiteral("100%"), "100\\%");
    assert.equal(likeLiteral("a_b"), "a\\_b");
    assert.equal(likeLiteral("c:\\x"), "c:\\\\x");
    assert.equal(likeLiteral("plain"), "plain");
  });
  it("every dashboard list that uses Prisma contains(q) goes through likeLiteral", () => {
    for (const f of ["app/api/dashboard/products/route.ts", "app/api/dashboard/discounts/route.ts", "app/api/dashboard/staff/route.ts", "app/api/dashboard/case-studies/route.ts", "app/api/dashboard/support-inbox/route.ts", "lib/orders/list-filters.ts", "lib/orders/invoice-list.ts", "lib/support/tenant-service.ts", "lib/product-import/csv-out.ts"]) {
      const s = src(f);
      assert.ok(!/contains: (lp\.q|q|filters\.search),/.test(s), `${f} passes an unescaped search term to contains`);
      assert.match(s, /likeLiteral\(/, f);
    }
  });
});

describe("invoices nav, route and page", () => {
  const ROLES = ["tenant_owner", "tenant_admin", "order_manager", "finance_manager", "product_manager", "content_manager"] as const;
  it("nav: owner, admin, order and finance managers see Invoices on every plan; others never", () => {
    for (const plan of ["startup", "standard", "business"] as const) {
      for (const r of ROLES) {
        const has = getVisibleNavSections([r], plan).some((s) => s.key === "invoices");
        assert.equal(has, ["tenant_owner", "tenant_admin", "order_manager", "finance_manager"].includes(r), `${r}/${plan}`);
      }
    }
  });
  it("invoices is not plan gated (every-plan feature, SRS 3.14.3): not in NAV_MIN_PLAN, never in the locked list", () => {
    assert.equal(NAV_MIN_PLAN.invoices, undefined);
    assert.ok(!getLockedNavSections(["tenant_owner"], "startup").some((s) => s.key === "invoices"));
  });
  it("has an icon, sits in the Commerce group right after Orders, and its page exists", () => {
    assert.ok(NAV_ICONS.invoices);
    const groups = groupNavSections(getVisibleNavSections(["tenant_owner"], "business"));
    const commerce = groups.find((g) => g.label === "Commerce")!;
    const keys = commerce.items.map((i) => i.key);
    assert.equal(keys[keys.indexOf("orders") + 1], "invoices");
    for (const f of ["page.tsx", "loading.tsx"]) assert.ok(existsSync(path.join(root, "app/(dashboard)/dashboard/invoices", f)));
  });
  it("API route: GET only, wrapped, guarded, never reads tenant from input", () => {
    const s = src("app/api/dashboard/invoices/route.ts");
    assert.match(s, /export const GET = withErrorHandling\(GETImpl\)/);
    assert.doesNotMatch(s, /export const (POST|PUT|PATCH|DELETE)/);
    assert.match(s, /guardOrdersRoute\(req, INVOICES_PATH, ORDER_DETAIL_READ_ROLES\)/);
    assert.doesNotMatch(s, /searchParams\.get\("tenant/);
  });
  it("page re-checks the role set and has no plan gate; the PDF route accepts the same roles", () => {
    assert.match(src("app/(dashboard)/dashboard/invoices/page.tsx"), /requireRole\(session, ORDER_DETAIL_READ_ROLES\)/);
    assert.match(src("app/api/dashboard/orders/[id]/invoice/route.ts"), /ORDER_DETAIL_READ_ROLES/);
  });
  it("loading.tsx mirrors the page structure (header, filter bar, table) and announces itself", () => {
    const l = src("app/(dashboard)/dashboard/invoices/loading.tsx");
    assert.match(l, /role="status"/);
    assert.match(l, /aria-busy="true"/);
    assert.match(l, /PageHeaderSkeleton/);
    assert.match(l, /TableSkeleton/);
    assert.match(l, /motion-reduce:animate-none/);
  });
});

describe("InvoicesListClient (static structure)", () => {
  it("is built from the shared dashboard list primitives with every state", () => {
    const s = src("components/dashboard/invoices/InvoicesListClient.tsx");
    assert.match(s, /useUrlList\(/);
    assert.match(s, /UrlSearchField/);
    assert.match(s, /FilterChips/);
    assert.match(s, /UrlPagination/);
    assert.match(s, /server=\{\{/);
    assert.match(s, /InvoiceDownload/);
    assert.match(s, /ListErrorPanel|Alert variant="destructive"/);
    assert.match(s, /No invoices yet/);
    assert.match(s, /No invoices match these filters/);
  });
  it("no hard-coded colours, inline styles or em dashes in the new UI", () => {
    for (const f of ["components/dashboard/invoices/InvoicesListClient.tsx", "app/(dashboard)/dashboard/invoices/loading.tsx", "app/(dashboard)/dashboard/invoices/page.tsx"]) {
      const s = src(f);
      assert.doesNotMatch(s, /#[0-9a-fA-F]{3,8}\b/, f);
      assert.doesNotMatch(s, /style=\{\{/, f);
      assert.doesNotMatch(s, /\u2014/, f);
    }
  });
});
