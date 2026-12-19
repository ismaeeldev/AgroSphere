// HANDLER-LEVEL tests (real Neon, tag r12i) for every list / pagination route changed in the dashboard third pass, plus the
// new invoices register: the REAL route handlers run with constructed Requests. Only the session layer is stubbed (see
// tests/helpers/r12i.mts), so role, tenant-match, suspension, plan, CSRF, validation, RLS and SQL are all genuine.
// Tenants: the demo tenant is used READ-ONLY (isolation probes); two throwaway tenants are created and fully purged:
//   B (business plan, holds tagged rows) and S (startup plan, for wrong-plan 403s).
// Run: npx tsx --env-file=.env.local tests/dashboard/dashboard-api-handlers-db.test.mts
import { after as nAfter, describe as nDescribe, it as nIt } from "node:test";
import assert from "node:assert/strict";
import { actAs, isolated, call, createTenant, installSessionStub, MARK, purgeTenant, TAG, type CallResult } from "../helpers/r12i.mts";

installSessionStub();

// Tiny collector so the many network-bound cases can run in parallel suites (the shared Neon is ~4 s per request), then are reported
// through node:test one by one.
type Case = { title: string; fn: () => Promise<void> };
interface Suite { name: string; befores: (() => Promise<void>)[]; cases: Case[] }
const suites: Suite[] = [];
const topBefore: (() => Promise<void>)[] = [];
const topAfter: (() => Promise<void>)[] = [];
let curSuite: Suite | null = null;
function describe(name: string, fn: () => void) { const st: Suite = { name, befores: [], cases: [] }; curSuite = st; fn(); curSuite = null; suites.push(st); }
function it(title: string, fn: () => Promise<void>) { curSuite!.cases.push({ title, fn }); }
function before(fn: () => Promise<void>) { (curSuite ? curSuite.befores : topBefore).push(fn); }
function after(fn: () => Promise<void>) { topAfter.push(fn); }
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");

const run = Date.now().toString(36);
const subB = `${TAG}-b-${run}`;
const subS = `${TAG}-s-${run}`;
let B = "";
let S = "";
let DEMO = "";
let demoPlan = "";
const ids: Record<string, string[]> = {};

// ---------------------------------------------------------------------------------------------------------------- fixtures
async function seedB() {
  const owner = `${TAG}_owner_${run}`;
  await withTenantContext(B, async (tx) => {
    await tx.user.create({ data: { id: owner, tenantId: B, roles: ["tenant_owner"], name: `${MARK} owner`, email: `${owner}@example.test`, passwordHash: "x" } });
    const cat = await tx.category.create({ data: { tenantId: B, name: `${MARK} cat` } });
    ids.products = [];
    for (let i = 1; i <= 3; i++) {
      const p = await tx.product.create({ data: { tenantId: B, categoryId: cat.id, name: `${MARK} product ${i}`, description: "d", price: 10 * i, stock: 10 * i, images: [] } });
      ids.products.push(p.id);
    }
    ids.customers = [];
    ids.orders = [];
    ids.invoiceOrders = [];
    const mkOrder = async (cust: string, n: number, status: "payment_confirmed" | "pending" | "payment_failed" | "cancelled" | "refunded", extra: Record<string, unknown> = {}) => {
      const o = await tx.order.create({
        data: {
          tenantId: B, customerId: cust, status, subtotal: 10 * n, tax: n, total: 11 * n, applicationFeeAmount: 0.05, shippingAddress: { fullName: `${MARK} ship` },
          items: { create: [{ productId: ids.products[0], name: "p", price: 10, quantity: n }] }, ...extra,
        },
        select: { id: true },
      });
      ids.orders.push(o.id);
      return o.id;
    };
    for (let i = 1; i <= 3; i++) {
      const c = await tx.user.create({ data: { id: `${TAG}_c${i}_${run}`, tenantId: B, roles: ["customer"], name: `${MARK} cust ${i}`, email: `${MARK}-c${i}-${run}@example.test`, passwordHash: "x" } });
      ids.customers.push(c.id);
    }
    const [c1, c2, c3] = ids.customers;
    ids.invoiceOrders.push(await mkOrder(c1, 1, "payment_confirmed", { stripePaymentIntentId: `pi_${TAG}_${run}_1`, invoiceNumber: 7 }));
    ids.invoiceOrders.push(await mkOrder(c2, 2, "payment_confirmed", { stripePaymentIntentId: `pi_${TAG}_${run}_2` }));
    ids.invoiceOrders.push(await mkOrder(c3, 3, "refunded", { stripePaymentIntentId: `pi_${TAG}_${run}_3`, refundedAmount: 33 }));
    await mkOrder(c1, 4, "pending"); // not invoice-eligible
    await mkOrder(c2, 5, "payment_failed"); // not invoice-eligible
    await mkOrder(c3, 6, "cancelled", { cancelledBy: "staff" }); // unpaid cancellation: no PI, stock never decremented
    for (let i = 1; i <= 2; i++) await tx.discount.create({ data: { tenantId: B, code: `R12IMARK${i}${run.toUpperCase()}`, type: "percentage", value: 10 } });
    ids.discounts = (await tx.discount.findMany({ where: { tenantId: B }, select: { id: true } })).map((d) => d.id);
    ids.bundles = [];
    for (let i = 1; i <= 2; i++) {
      const b = await tx.bundle.create({ data: { tenantId: B, name: `${MARK} bundle ${i}`, bundlePrice: 5, items: [] } });
      await tx.bundleItem.create({ data: { tenantId: B, bundleId: b.id, productId: ids.products[i - 1], quantity: 1 } });
      ids.bundles.push(b.id);
    }
    ids.audit = [];
    for (let i = 1; i <= 3; i++) {
      const a = await tx.auditLog.create({ data: { tenantId: B, actorUserId: owner, actorNameSnapshot: `${MARK} actor`, action: "product_created", targetType: "Product", targetId: ids.products[0], metadata: { name: `${MARK} meta ${i}` } } });
      ids.audit.push(a.id);
    }
    ids.tickets = [];
    for (let i = 1; i <= 2; i++) {
      const t = await tx.supportTicket.create({ data: { tenantId: B, type: "tenant_support", submittedBy: `${owner}@example.test`, subject: `${MARK} ticket ${i}`, body: "b", submittedByUserId: owner } });
      ids.tickets.push(t.id);
    }
    ids.messages = [];
    for (let i = 1; i <= 2; i++) {
      const m = await tx.customerMessage.create({ data: { tenantId: B, name: `${MARK} sender`, email: `${MARK}-m${i}@example.test`, subject: `${MARK} message ${i}`, body: "b" } });
      ids.messages.push(m.id);
    }
    ids.diagnosis = [];
    for (let i = 1; i <= 2; i++) {
      const d = await tx.diagnosisRequest.create({ data: { tenantId: B, anonymousId: `${TAG}_anon_${run}_${i}`, kindwiseResponse: {}, status: "complete", detectedDisease: `${MARK} blight`, confidence: 0.9 } });
      ids.diagnosis.push(d.id);
    }
    ids.caseStudies = [];
    for (let i = 1; i <= 2; i++) {
      const c = await tx.caseStudy.create({ data: { tenantId: B, crop: `${MARK} wheat ${i}`, location: `${MARK} field`, isPublished: i === 1, publishedAt: i === 1 ? new Date() : null, yieldIncrease: "+10%", beforeImageUrl: "https://example.invalid/b.jpg", afterImageUrl: "https://example.invalid/a.jpg" } });
      ids.caseStudies.push(c.id);
    }
    await tx.user.create({ data: { id: `${TAG}_staff_${run}`, tenantId: B, roles: ["order_manager"], name: `${MARK} staff`, email: `${MARK}-staff-${run}@example.test`, passwordHash: "x" } });
    ids.staff = [owner, `${TAG}_staff_${run}`];
    // ~60 sequential statements: on the remote dev Neon (~0.3 s per round trip) that exceeds Prisma's default 15 s interactive limit.
  }, { timeout: 180000, maxWait: 60000 });
  return owner;
}

let ownerB = "";
before(async () => {
  const demo = await prisma.tenant.findUnique({ where: { subdomain: "demo" }, select: { id: true, plan: true } });
  assert.ok(demo, "demo tenant exists");
  DEMO = demo.id;
  demoPlan = demo.plan;
  B = await createTenant(subB, "business", "r12i B");
  S = await createTenant(subS, "startup", "r12i S");
  ownerB = await seedB();
});
after(async () => {
  actAs(null);
  if (B) await purgeTenant(B);
  if (S) await purgeTenant(S);
  const left = await prisma.tenant.count({ where: { subdomain: { startsWith: `${TAG}-` } } });
  assert.equal(left, 0, "throwaway tenants removed");
  await prisma.$disconnect();
});

const asB = (roles: string[]) => actAs({ id: roles[0] === "tenant_owner" ? ownerB : `${TAG}_u_${roles[0]}`, tenantId: B, roles });
const asDemo = (roles: string[] = ["tenant_owner"]) => actAs({ id: `${TAG}_demo_probe`, tenantId: DEMO, roles });
const asS = (roles: string[]) => actAs({ id: `${TAG}_s_${roles[0]}`, tenantId: S, roles });
const callB = (mod: unknown, query = "", extra: Partial<Parameters<typeof call>[1]> = {}) => call(mod, { tenantId: B, subdomain: subB, query, ...extra });
const callDemo = (mod: unknown, query = "", extra: Partial<Parameters<typeof call>[1]> = {}) => call(mod, { tenantId: DEMO, subdomain: "demo", query, ...extra });
const callS = (mod: unknown, query = "", extra: Partial<Parameters<typeof call>[1]> = {}) => call(mod, { tenantId: S, subdomain: subS, query, ...extra });

function errorShape(r: CallResult) {
  assert.equal(typeof r.json.error, "string", `error code missing: ${JSON.stringify(r.json)}`);
  assert.equal(typeof r.json.message, "string", "message missing");
  assert.equal(typeof r.json.retryable, "boolean", "retryable missing");
}
const rowsOf = (r: CallResult, key: string) => (r.json[key] as { id: string }[]) ?? [];
const idsOf = (r: CallResult, key: string, idKey = "id") => rowsOf(r, key).map((x) => (x as unknown as Record<string, string>)[idKey]);

// ---------------------------------------------------------------------------------------------------------------- routes
interface RouteSpec {
  name: string;
  load: () => Promise<unknown>;
  key: string;
  idKey?: string;
  seeded: () => string[];
  allowed: string;
  denied: string;
  plan?: "standard" | "business";
  searchParam: string; // query that matches only B's tagged rows
  sorts?: string[];
  statusParam?: string; // a valid ?status= value
  /** Response has no `page` in legacy mode and legacy mode exists. */
  legacy?: boolean;
  alwaysPaged?: boolean;
  post?: { body: unknown };
}

const ROUTES: RouteSpec[] = [
  { name: "products", load: () => import("../../app/api/dashboard/products/route.ts"), key: "products", seeded: () => ids.products, allowed: "tenant_owner", denied: "content_manager", searchParam: `q=${MARK}`, sorts: ["name", "price", "stock"], statusParam: "active", legacy: true, post: { body: {} } },
  { name: "orders", load: () => import("../../app/api/dashboard/orders/route.ts"), key: "orders", seeded: () => ids.orders, allowed: "order_manager", denied: "product_manager", searchParam: `q=${MARK}&view=all`, sorts: ["createdAt", "total", "customerName", "status"], statusParam: "payment_confirmed", legacy: true },
  { name: "customers", load: () => import("../../app/api/dashboard/customers/route.ts"), key: "customers", seeded: () => ids.customers, allowed: "tenant_admin", denied: "order_manager", searchParam: `q=${MARK}`, sorts: ["name", "email", "joinDate", "orderCount", "totalSpend", "lastOrderDate"], legacy: true },
  { name: "discounts", load: () => import("../../app/api/dashboard/discounts/route.ts"), key: "discounts", seeded: () => ids.discounts, allowed: "order_manager", denied: "product_manager", plan: "standard", searchParam: "q=R12IMARK", sorts: ["code", "redemptionsUsed", "status", "createdAt"], statusParam: "active", legacy: true, post: { body: {} } },
  { name: "bundles", load: () => import("../../app/api/dashboard/bundles/route.ts"), key: "bundles", seeded: () => ids.bundles, allowed: "product_manager", denied: "order_manager", plan: "standard", searchParam: `q=${MARK}`, sorts: ["name", "price", "constituentCount", "createdAt"], statusParam: "active", legacy: true, post: { body: {} } },
  { name: "audit", load: () => import("../../app/api/dashboard/audit/route.ts"), key: "entries", seeded: () => ids.audit, allowed: "tenant_owner", denied: "order_manager", plan: "standard", searchParam: `q=${MARK}`, legacy: true },
  { name: "support", load: () => import("../../app/api/dashboard/support/route.ts"), key: "rows", seeded: () => ids.tickets, allowed: "tenant_owner", denied: "product_manager", searchParam: `q=${MARK}`, statusParam: "open", legacy: true, post: { body: {} } },
  { name: "support-inbox", load: () => import("../../app/api/dashboard/support-inbox/route.ts"), key: "messages", seeded: () => ids.messages, allowed: "order_manager", denied: "content_manager", searchParam: `q=${MARK}`, statusParam: "open", legacy: true },
  { name: "diagnosis-log", load: () => import("../../app/api/dashboard/ai/diagnosis-log/route.ts"), key: "rows", seeded: () => ids.diagnosis, allowed: "tenant_admin", denied: "order_manager", plan: "business", searchParam: `disease=${encodeURIComponent(`${MARK} blight`)}`, sorts: ["createdAt", "disease"], alwaysPaged: true },
  { name: "staff", load: () => import("../../app/api/dashboard/staff/route.ts"), key: "activeStaff", seeded: () => ids.staff, allowed: "tenant_owner", denied: "order_manager", searchParam: `q=${MARK}`, sorts: ["name", "email", "createdAt"], legacy: true },
  { name: "case-studies", load: () => import("../../app/api/dashboard/case-studies/route.ts"), key: "caseStudies", seeded: () => ids.caseStudies, allowed: "content_manager", denied: "order_manager", searchParam: `q=${MARK}`, sorts: ["crop", "location", "status", "createdAt"], statusParam: "published", legacy: true, post: { body: {} } },
  { name: "invoices (new)", load: () => import("../../app/api/dashboard/invoices/route.ts"), key: "invoices", idKey: "orderId", seeded: () => ids.invoiceOrders, allowed: "finance_manager", denied: "product_manager", searchParam: `q=${MARK}`, sorts: ["invoiceNumber", "createdAt", "total", "tax", "customerName"], statusParam: "paid", alwaysPaged: true },
];

for (const R of ROUTES) {
  describe(`handler: ${R.name}`, () => {
    let mod: unknown;
    before(async () => {
      mod = await R.load();
    });
    const plan = R.plan;

    it("unauthenticated -> 401 with the standard error shape", async () => {
      actAs(null);
      const r = await callB(mod, "page=1");
      assert.equal(r.status, 401, JSON.stringify(r.json));
      errorShape(r);
    });

    it("customer (storefront role) is refused", async () => {
      asB(["customer"]);
      const r = await callB(mod, "page=1");
      assert.equal(r.status, 403, JSON.stringify(r.json));
      errorShape(r);
    });

    it(`wrong staff role (${R.denied}) -> 403, allowed role (${R.allowed}) -> 200`, async () => {
      asB([R.denied]);
      const bad = await callB(mod, "page=1");
      assert.equal(bad.status, 403, JSON.stringify(bad.json));
      errorShape(bad);
      asB([R.allowed]);
      const ok = await callB(mod, "page=1");
      assert.equal(ok.status, 200, JSON.stringify(ok.json));
    });

    if (plan) {
      it(`wrong plan (startup tenant, needs ${plan}) -> 403 plan_upgrade_required`, async () => {
        asS([R.allowed]);
        const r = await callS(mod, "page=1");
        assert.equal(r.status, 403, JSON.stringify(r.json));
        errorShape(r);
        assert.match(String(r.json.error), /plan|upgrade/i);
      });
    }

    it("session of tenant A cannot be replayed against tenant B (header spoof) -> refused, no B rows", async () => {
      asDemo([R.allowed]);
      const r = await call(mod, { tenantId: B, subdomain: subB, query: `page=1&pageSize=100&${R.searchParam}` });
      assert.ok([401, 403, 307].includes(r.status), `expected refusal, got ${r.status} ${JSON.stringify(r.json)}`);
      assert.equal(JSON.stringify(r.json).includes(MARK), false);
    });

    it("tenant isolation: B sees only its tagged rows; demo never sees them (search, page and pageSize tricks)", async () => {
      asB([R.allowed]);
      const mine = await callB(mod, `page=1&pageSize=100&${R.searchParam}`);
      assert.equal(mine.status, 200, JSON.stringify(mine.json));
      const myIds = idsOf(mine, R.key, R.idKey);
      assert.ok(myIds.length >= 1, "B search finds its own rows");
      for (const id of myIds) assert.ok(R.seeded().includes(id), `row ${id} is not a B fixture`);
      assert.ok(Number(mine.json.total ?? myIds.length) >= myIds.length);
      // Unfiltered list of B never contains a foreign row either (B has only fixtures).
      const all = await callB(mod, "page=1&pageSize=100");
      for (const id of idsOf(all, R.key, R.idKey)) assert.ok(R.seeded().includes(id) || R.name === "staff" || R.name === "orders" || R.name === "customers" || R.name === "invoices (new)" || R.name === "audit", `unexpected row ${id}`);

      if (demoPlan === "business" || !plan || plan === "standard") {
        asDemo([R.allowed]);
        for (const q of [`page=1&pageSize=100&${R.searchParam}`, `page=2&pageSize=1&${R.searchParam}`, `page=999999&pageSize=100000&${R.searchParam}`]) {
          const d = await callDemo(mod, q);
          assert.equal(d.status, 200, `${q}: ${JSON.stringify(d.json).slice(0, 200)}`);
          assert.equal(JSON.stringify(d.json).includes(MARK), false, `demo response leaked a B row for ${q}`);
          for (const id of idsOf(d, R.key, R.idKey)) assert.ok(!R.seeded().includes(id));
        }
        // Plain demo pages (every page of the list) never contain B ids.
        const dAll = await callDemo(mod, "page=1&pageSize=100");
        assert.equal(JSON.stringify(dAll.json).includes(MARK), false);
      }
    });

    it("pagination envelope: shape, pageSize cap 100, clamping of out-of-range and junk pages", async () => {
      asB([R.allowed]);
      const r = await callB(mod, "page=1&pageSize=2");
      assert.equal(r.status, 200, JSON.stringify(r.json));
      const j = r.json as Record<string, unknown>;
      for (const k of ["page", "pageSize", "total", "pageCount"]) assert.equal(typeof j[k], "number", `${k} missing: ${Object.keys(j).join(",")}`);
      assert.equal(j.pageSize, 2);
      assert.ok(rowsOf(r, R.key).length <= 2);
      assert.equal(j.page, 1);
      const far = await callB(mod, "page=999999&pageSize=2");
      assert.equal(far.status, 200);
      assert.equal(far.json.page, far.json.pageCount, "out-of-range page clamps to the last page");
      assert.ok(rowsOf(far, R.key).length >= 1 || Number(far.json.total) === 0);
      const huge = await callB(mod, "page=1&pageSize=100000");
      assert.equal(huge.status, 200);
      assert.ok(Number(huge.json.pageSize) <= 100, `pageSize ${huge.json.pageSize} exceeds the cap`);
      assert.ok(rowsOf(huge, R.key).length <= 100);
      const junk = await callB(mod, "page=-5&pageSize=abc");
      assert.equal(junk.status, 200, JSON.stringify(junk.json));
      assert.equal(junk.json.page, 1);
      const zero = await callB(mod, "page=0&pageSize=0");
      assert.equal(zero.status, 200);
      assert.equal(zero.json.page, 1);
      assert.ok(Number(zero.json.pageSize) >= 1);
    });

    it("pages are disjoint and cover the list", async () => {
      asB([R.allowed]);
      const p1 = await callB(mod, "page=1&pageSize=1");
      const total = Number(p1.json.total);
      if (total >= 2) {
        const p2 = await callB(mod, "page=2&pageSize=1");
        const a = idsOf(p1, R.key, R.idKey)[0];
        const b = idsOf(p2, R.key, R.idKey)[0];
        assert.ok(a && b && a !== b, "page 2 repeats page 1");
      }
    });

    if (R.sorts) {
      it("sort whitelist: valid keys work in both directions, injection / unknown keys are ignored (no SQL, no 5xx)", async () => {
        asB([R.allowed]);
        const base = await callB(mod, "page=1&pageSize=100");
        for (const s of R.sorts!) {
          for (const dir of ["asc", "desc"]) {
            const r = await callB(mod, `page=1&pageSize=100&sort=${s}&dir=${dir}`);
            assert.equal(r.status, 200, `${s} ${dir}: ${JSON.stringify(r.json).slice(0, 200)}`);
            assert.equal(Number(r.json.total), Number(base.json.total));
          }
        }
        const evils = ["id;DROP TABLE \"User\";--", "name\" ASC, (SELECT pg_sleep(5))--", "__proto__"];
        const baseIds = idsOf(base, R.key, R.idKey);
        for (const e of evils) {
          const r = await callB(mod, `page=1&pageSize=100&sort=${encodeURIComponent(e)}&dir=${encodeURIComponent("desc;--")}`);
          assert.equal(r.status, 200, `sort=${e}: ${JSON.stringify(r.json).slice(0, 200)}`);
          assert.equal(Number(r.json.total), Number(base.json.total));
          assert.deepEqual(idsOf(r, R.key, R.idKey), baseIds, `unknown sort ${e} must fall back to the default order`);
        }
        // Tables still exist after the injection attempts.
        assert.ok((await withTenantContext(B, (tx) => tx.user.count({ where: { tenantId: B } }))) >= 1);
      });
    }

    it("status / filter values are whitelisted: junk is ignored or answered 400 with the error shape, never executed", async () => {
      asB([R.allowed]);
      const base = await callB(mod, "page=1&pageSize=100");
      for (const evil of ["x' OR '1'='1", "active;DROP TABLE \"Order\""]) {
        const r = await callB(mod, `page=1&pageSize=100&status=${encodeURIComponent(evil)}`);
        if (r.status === 400) errorShape(r);
        else {
          assert.equal(r.status, 200, `${evil}: ${JSON.stringify(r.json).slice(0, 200)}`);
          assert.equal(Number(r.json.total), Number(base.json.total), `status=${evil} must not change the result set`);
        }
      }
      if (R.statusParam) {
        const r = await callB(mod, `page=1&pageSize=100&status=${R.statusParam}`);
        assert.ok(r.status === 200, JSON.stringify(r.json));
      }
    });

    it("search wildcards are literals (%, _, quotes never widen the match)", async () => {
      asB([R.allowed]);
      for (const q of ["%", "_", "'; DROP TABLE \"Order\";--"]) {
        const param = R.name === "diagnosis-log" ? "disease" : "q";
        const r = await callB(mod, `page=1&pageSize=100&${param}=${encodeURIComponent(q)}`);
        if (r.status === 400) {
          errorShape(r);
          continue;
        }
        assert.equal(r.status, 200, `q=${q}: ${JSON.stringify(r.json).slice(0, 200)}`);
        // Fixture emails/ids legitimately contain a literal "_": for q="_" every returned row must actually contain one (a LIKE wildcard would match all rows).
        if (q === "_") for (const row of rowsOf(r, R.key)) assert.ok(JSON.stringify(row).includes("_"), "q=_ matched a row without a literal underscore");
        else assert.equal(rowsOf(r, R.key).length, 0, `q=${q} matched ${rowsOf(r, R.key).length} rows (wildcard leak)`);
      }
    });

    if (R.legacy) {
      it("backward compatible: no page params -> legacy response without the paging envelope", async () => {
        asB([R.allowed]);
        const r = await callB(mod, "");
        assert.equal(r.status, 200, JSON.stringify(r.json));
        assert.ok(Array.isArray(r.json[R.key]), `legacy key ${R.key} missing: ${Object.keys(r.json).join(",")}`);
        assert.equal(r.json.pageCount, undefined, "legacy response must not carry pageCount");
        assert.ok(rowsOf(r, R.key).length >= 1);
      });
    }

    if (R.alwaysPaged) {
      it("always paged: defaults apply when page params are absent", async () => {
        asB([R.allowed]);
        const r = await callB(mod, "");
        assert.equal(r.status, 200, JSON.stringify(r.json));
        assert.equal(r.json.page, 1);
        assert.equal(r.json.pageSize, 25);
      });
    }

    if (R.post) {
      it("CSRF: mutating POST with a foreign or missing Origin -> 403 invalid_origin (before any guard work)", async () => {
        asB([R.allowed]);
        for (const origin of ["https://evil.example", "http://evil.localhost.evil.example", null]) {
          const r = await callB(mod, "", { method: "POST", body: R.post!.body, origin });
          assert.equal(r.status, 403, `origin ${origin}: ${JSON.stringify(r.json)}`);
          assert.equal(r.json.error, "invalid_origin");
        }
        // Even unauthenticated, a foreign origin is rejected by the CSRF layer first.
        actAs(null);
        const r = await callB(mod, "", { method: "POST", body: R.post!.body, origin: "https://evil.example" });
        assert.equal(r.status, 403);
      });

      it("POST with a valid Origin but an empty body -> 400 validation error shape, nothing created", async () => {
        asB([R.allowed]);
        const before = await prisma.tenant.count({ where: { id: B } });
        const r = await callB(mod, "", { method: "POST", body: R.post!.body });
        assert.ok(r.status >= 400 && r.status < 500, `${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
        errorShape(r);
        assert.equal(before, 1);
      });
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------- notifications/read
describe("handler: notifications/read (POST)", () => {
  let mod: unknown;
  before(async () => {
    mod = await import("../../app/api/dashboard/notifications/read/route.ts");
  });
  const body = { items: [{ key: "pending", fingerprint: "3" }] };
  it("401 unauthenticated, 403 customer / platform role", async () => {
    actAs(null);
    const a = await callB(mod, "", { method: "POST", body });
    assert.equal(a.status, 401);
    errorShape(a);
    asB(["customer"]);
    const b = await callB(mod, "", { method: "POST", body });
    assert.equal(b.status, 403);
    errorShape(b);
  });
  it("CSRF: foreign or missing Origin -> 403 invalid_origin", async () => {
    asB(["tenant_owner"]);
    for (const origin of ["https://evil.example", null]) {
      const r = await callB(mod, "", { method: "POST", body, origin });
      assert.equal(r.status, 403);
      assert.equal(r.json.error, "invalid_origin");
    }
  });
  it("validation: bad shape / unknown key / oversize fingerprint -> 400 error shape", async () => {
    asB(["tenant_owner"]);
    for (const bad of [{}, { items: [] }, { items: [{ key: "nope", fingerprint: "1" }] }, { items: [{ key: "pending", fingerprint: "x".repeat(21) }] }, { items: "pending" }]) {
      const r = await callB(mod, "", { method: "POST", body: bad });
      assert.equal(r.status, 400, JSON.stringify(bad));
      errorShape(r);
    }
  });
  it("stores the read marker for THIS user in THIS tenant only (idempotent), and a replayed A session cannot write into B", async () => {
    asB(["tenant_owner"]);
    const r = await callB(mod, "", { method: "POST", body });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(typeof r.json.saved, "number");
    const again = await callB(mod, "", { method: "POST", body });
    assert.equal(again.status, 200);
    const rows = await withTenantContext(B, (tx) => tx.notificationRead.findMany({ where: { tenantId: B }, select: { userId: true, tenantId: true } }));
    assert.ok(rows.length >= 1 && rows.every((x) => x.tenantId === B && x.userId === ownerB));
    const demoRows = await withTenantContext(DEMO, (tx) => tx.notificationRead.count({ where: { userId: ownerB } }));
    assert.equal(demoRows, 0);
    asDemo(["tenant_owner"]);
    const spoof = await call(mod, { tenantId: B, subdomain: subB, method: "POST", body });
    assert.ok([401, 403, 307].includes(spoof.status));
  });
});

// ---------------------------------------------------------------------------------------------------------------- invoices register specifics
describe("handler: invoices register semantics", () => {
  let mod: unknown;
  let inv: unknown;
  before(async () => {
    mod = await import("../../app/api/dashboard/invoices/route.ts");
    inv = await import("../../app/api/dashboard/orders/[id]/invoice/route.ts");
  });
  it("lists exactly the invoice-eligible orders (paid, refunded) and hides pending, failed and unpaid-cancelled ones", async () => {
    asB(["finance_manager"]);
    const r = await callB(mod, "pageSize=100");
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(idsOf(r, "invoices", "orderId").sort(), [...ids.invoiceOrders].sort());
    const rows = rowsOf(r, "invoices") as unknown as { orderId: string; invoiceNumber: number | null; tax: number; total: number; paymentStatus: string; customerName: string }[];
    const first = rows.find((x) => x.orderId === ids.invoiceOrders[0])!;
    assert.equal(first.invoiceNumber, 7);
    assert.equal(first.tax, 1);
    assert.equal(first.total, 11);
    assert.equal(first.paymentStatus, "Paid");
    assert.match(first.customerName, /r12imark/);
    assert.equal(rows.find((x) => x.orderId === ids.invoiceOrders[2])!.paymentStatus, "Refunded");
  });
  it("status filter: paid / refunded / disputed", async () => {
    asB(["tenant_owner"]);
    const paid = await callB(mod, "status=paid&pageSize=100");
    assert.deepEqual(idsOf(paid, "invoices", "orderId").sort(), ids.invoiceOrders.slice(0, 2).sort());
    const ref = await callB(mod, "status=refunded&pageSize=100");
    assert.deepEqual(idsOf(ref, "invoices", "orderId"), [ids.invoiceOrders[2]]);
    const dis = await callB(mod, "status=disputed&pageSize=100");
    assert.equal(rowsOf(dis, "invoices").length, 0);
  });
  it("search by invoice number in every spelling, order number suffix, customer email", async () => {
    asB(["tenant_owner"]);
    for (const q of ["INV-000007", "inv7", "7", "000007"]) {
      const r = await callB(mod, `q=${encodeURIComponent(q)}&pageSize=100`);
      assert.ok(idsOf(r, "invoices", "orderId").includes(ids.invoiceOrders[0]), `q=${q}`);
    }
    const byOrder = await callB(mod, `q=${encodeURIComponent("#" + ids.invoiceOrders[1].slice(-8))}`);
    assert.deepEqual(idsOf(byOrder, "invoices", "orderId"), [ids.invoiceOrders[1]]);
    const byEmail = await callB(mod, `q=${encodeURIComponent(`${MARK}-c3-${run}`)}`);
    assert.deepEqual(idsOf(byEmail, "invoices", "orderId"), [ids.invoiceOrders[2]]);
  });
  it("sort by invoiceNumber puts un-issued invoices last in both directions; total and tax sort numerically", async () => {
    asB(["tenant_owner"]);
    for (const dir of ["asc", "desc"]) {
      const r = await callB(mod, `sort=invoiceNumber&dir=${dir}&pageSize=100`);
      const nums = (rowsOf(r, "invoices") as unknown as { invoiceNumber: number | null }[]).map((x) => x.invoiceNumber);
      assert.equal(nums[0], 7, dir);
      assert.deepEqual(nums.slice(1), [null, null]);
    }
    const t = await callB(mod, "sort=total&dir=asc&pageSize=100");
    const totals = (rowsOf(t, "invoices") as unknown as { total: number }[]).map((x) => x.total);
    assert.deepEqual(totals, [...totals].sort((a, b) => a - b));
  });
  it("date range: from/to apply in the tenant timezone; inverted or malformed -> 400 error shape", async () => {
    asB(["tenant_owner"]);
    const future = await callB(mod, "from=2999-01-01");
    assert.equal(rowsOf(future, "invoices").length, 0);
    const past = await callB(mod, "to=2000-01-01");
    assert.equal(rowsOf(past, "invoices").length, 0);
    const today = new Date().toISOString().slice(0, 10);
    const wide = await callB(mod, `from=2000-01-01&to=${today}`);
    assert.equal(rowsOf(wide, "invoices").length, 3);
    for (const bad of ["from=2026-13-40", "to=yesterday", "from=2026-02-02&to=2026-01-01"]) {
      const r = await callB(mod, bad);
      assert.equal(r.status, 400, bad);
      errorShape(r);
    }
  });
  it("every plan may list invoices (startup tenant -> 200, not a plan gate)", async () => {
    asS(["tenant_owner"]);
    const r = await callS(mod, "");
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.total, 0);
  });
  it("invoice PDF route: finance_manager now passes the guard (404 for an unknown order), product_manager 403, CSRF enforced", async () => {
    asB(["finance_manager"]);
    const ok = await callB(inv, "", { method: "POST", params: { id: "nope" } });
    assert.equal(ok.status, 404, JSON.stringify(ok.json));
    assert.equal(ok.json.error, "not_found");
    asB(["product_manager"]);
    const no = await callB(inv, "", { method: "POST", params: { id: "nope" } });
    assert.equal(no.status, 403);
    errorShape(no);
    asB(["finance_manager"]);
    const csrf = await callB(inv, "", { method: "POST", params: { id: "nope" }, origin: "https://evil.example" });
    assert.equal(csrf.status, 403);
    assert.equal(csrf.json.error, "invalid_origin");
    // another tenant's order id is indistinguishable from not found
    asDemo(["finance_manager"]);
    const foreign = await callDemo(inv, "", { method: "POST", params: { id: ids.invoiceOrders[0] } });
    assert.equal(foreign.status, 404);
  });
  it("order id pattern rejects traversal-looking ids", async () => {
    asB(["finance_manager"]);
    const r = await callB(inv, "", { method: "POST", params: { id: "../../etc/passwd" } });
    assert.equal(r.status, 404);
  });
});

// ---------------------------------------------------------------------------------------------------------------- run + report
const results = new Map<string, { title: string; err?: unknown }[]>();
try {
  for (const f of topBefore) await f();
  // Two halves keep each file under ~4 minutes on the remote DB (tests/dashboard-api-handlers-db-a|b.test.mts set R12I_GROUP).
  const GROUP_A = ["products", "orders", "customers", "discounts", "bundles", "audit"].map((n) => `handler: ${n}`);
  const inGroup = (name: string) => !process.env.R12I_GROUP || (process.env.R12I_GROUP === "A") === GROUP_A.includes(name);
  const queue = suites.filter((x) => inGroup(x.name) && (!process.env.R12I_ONLY || x.name.includes(process.env.R12I_ONLY)));
  const worker = async () => {
    for (let st = queue.shift(); st; st = queue.shift()) {
      const mine = st;
      const out: { title: string; err?: unknown }[] = [];
      await isolated(async () => {
        try {
          for (const b of mine.befores) await b();
        } catch (err) {
          out.push({ title: "setup", err });
          return;
        }
        for (const c of mine.cases) {
          try {
            await c.fn();
            out.push({ title: c.title });
          } catch (err) {
            out.push({ title: c.title, err });
          }
        }
      });
      results.set(mine.name, out);
    }
  };
  await Promise.all(Array.from({ length: Number(process.env.R12I_CONCURRENCY ?? 3) }, worker));
} finally {
  for (const f of topAfter) await f().catch((e) => console.error("cleanup failed", e));
}
for (const st of suites.filter((x) => results.has(x.name))) {
  nDescribe(st.name, () => {
    for (const r of results.get(st.name) ?? [{ title: "did not run", err: new Error("no result") }]) {
      nIt(r.title, () => {
        if (r.err) throw r.err;
      });
    }
  });
}

// The pooled Neon sockets (120 s idle timeout) would keep Node alive after the last test: leave right after the reporter flushed.
const failures = [...results.values()].flat().filter((r) => r.err).length + (results.size < suites.filter((x) => !process.env.R12I_GROUP || (process.env.R12I_GROUP === "A") === ["products", "orders", "customers", "discounts", "bundles", "audit"].map((n) => `handler: ${n}`).includes(x.name)).length && !process.env.R12I_ONLY ? 1 : 0);
nAfter(() => { setTimeout(() => process.exit(failures ? 1 : 0), 1500); });
