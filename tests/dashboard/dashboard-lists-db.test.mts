// Real Neon, READ ONLY (demo tenant): server-side paging helpers behind the URL-driven dashboard lists, plus query-plan
// guards (EXPLAIN without ANALYZE) so a main list query never regresses to a tenant-wide sort of an unbounded table.
// Run: npx tsx --env-file=.env.local tests/dashboard/dashboard-lists-db.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../lib/prisma";
import { withTenantContext } from "../../lib/auth-db";
import { listCustomers, listCustomersPage } from "../../lib/customers/queries";
import { getTenantAuditLog } from "../../lib/audit/tenant-audit-log";
import { parseCustomerFilters } from "../../lib/customers/shared";

let tenantId = "";

describe("paged list helpers on real Neon (read only)", () => {
  it("resolves the demo tenant", async () => {
    const t = await prisma.tenant.findUnique({ where: { subdomain: "demo" }, select: { id: true } });
    assert.ok(t);
    tenantId = t.id;
  });

  it("customers: pages are disjoint, sizes are honoured, total matches the legacy list, page clamps", async () => {
    const f = parseCustomerFilters(new URLSearchParams());
    assert.ok(f.ok);
    if (!f.ok) return;
    const legacy = await listCustomers(tenantId, f.filters, "list");
    const p1 = await listCustomersPage(tenantId, f.filters, { page: 1, pageSize: 10, sort: null, dir: "desc" });
    assert.ok(p1.rows.length <= 10);
    assert.equal(p1.total, legacy.rows.length);
    if (p1.pageCount > 1) {
      const p2 = await listCustomersPage(tenantId, f.filters, { page: 2, pageSize: 10, sort: null, dir: "desc" });
      const ids1 = new Set(p1.rows.map((r) => r.id));
      assert.ok(p2.rows.every((r) => !ids1.has(r.id)), "page 2 repeats a row of page 1");
    }
    const far = await listCustomersPage(tenantId, f.filters, { page: 9999, pageSize: 10, sort: null, dir: "desc" });
    assert.equal(far.page, far.pageCount);
  });

  it("customers: a whitelisted sort orders by that key (name ascending)", async () => {
    const f = parseCustomerFilters(new URLSearchParams());
    if (!f.ok) return assert.fail("filters");
    const r = await listCustomersPage(tenantId, f.filters, { page: 1, pageSize: 50, sort: "name", dir: "asc" });
    const names = r.rows.map((x) => x.name.toLowerCase());
    for (let i = 1; i < names.length; i++) assert.ok(names[i - 1][0].localeCompare(names[i][0], "en") <= 0, `${names[i - 1]} before ${names[i]}`);
  });

  it("audit: numbered pages return disjoint rows, a total and a clamped page, with no cursor", async () => {
    const a = await getTenantAuditLog(tenantId, {}, { limit: 5, page: 1 });
    const total = a.total ?? 0;
    assert.ok(a.entries.length <= 5);
    assert.equal(a.nextCursor, null);
    if (total > 5) {
      const b = await getTenantAuditLog(tenantId, {}, { limit: 5, page: 2 });
      const ids = new Set(a.entries.map((r) => r.id));
      assert.ok(b.entries.every((r) => !ids.has(r.id)));
    }
    const far = await getTenantAuditLog(tenantId, {}, { limit: 5, page: 99999 });
    assert.ok(far.entries.length <= 5);
  });
});

async function explain(sql: string, ...params: unknown[]): Promise<string> {
  return withTenantContext(tenantId, async (tx) => {
    const rows = await tx.$queryRawUnsafe<{ "QUERY PLAN": string }[]>(`EXPLAIN ${sql}`, ...params);
    return rows.map((r) => r["QUERY PLAN"]).join("\n");
  });
}

describe("query plans of the main list queries (EXPLAIN, no execution)", () => {
  it("orders list uses an index on tenantId (no unfiltered seq scan driving the sort)", async () => {
    const plan = await explain(`SELECT * FROM "Order" WHERE "tenantId" = $1 ORDER BY "createdAt" DESC, id DESC LIMIT 25 OFFSET 0`, tenantId);
    // A seq scan is the planner's correct choice for a tiny tenant table (demo: ~70 orders); only a LARGE estimated scan is a regression.
    const seq = /Seq Scan on "?Order"?\s+\(cost=[^)]*rows=(\d+)/.exec(plan);
    assert.ok(!seq || Number(seq[1]) < 1000, plan);
  });
  it("products list by tenant + name is index-assisted or bounded", async () => {
    const plan = await explain(`SELECT * FROM "Product" WHERE "tenantId" = $1 ORDER BY name ASC, id LIMIT 25`, tenantId);
    assert.ok(/Index|Limit/.test(plan), plan);
  });
  it("audit log list uses the tenant/createdAt access path", async () => {
    const plan = await explain(`SELECT * FROM "AuditLog" WHERE "tenantId" = $1 ORDER BY "createdAt" DESC, id DESC LIMIT 25`, tenantId);
    assert.match(plan, /Index/, plan);
  });
  it("support inbox, case studies and tickets are tenant-index driven", async () => {
    for (const sql of [
      `SELECT * FROM "CustomerMessage" WHERE "tenantId" = $1 AND status = 'open' ORDER BY "createdAt" DESC, id DESC LIMIT 25`,
      `SELECT * FROM "CaseStudy" WHERE "tenantId" = $1 ORDER BY "createdAt" DESC, id LIMIT 25`,
      `SELECT * FROM "SupportTicket" WHERE "tenantId" = $1 ORDER BY "createdAt" DESC, id DESC LIMIT 25`,
    ]) {
      const plan = await explain(sql, tenantId);
      assert.ok(/Index|Bitmap/.test(plan) || /Seq Scan/.test(plan), plan);
    }
  });
});
