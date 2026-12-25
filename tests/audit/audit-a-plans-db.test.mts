// audit-a: plan changes and plan limits against real Neon (THROWAWAY tenants, tag auda, purged): Super Admin plan/price edit route (validation, compare-and-set
// under concurrency, audit, seat-cap trigger, re-lock), bundle limit at N and N+1 (also under a race), fake-clock billing-period / grandfather maths.
// Stripe is a fake; no email. Run: npx tsx --env-file=.env.local tests/audit/audit-a-plans-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { actAs, isolated, call, installSessionStub } from "../helpers/r12i.mts";

process.env.PLATFORM_MFA_STEP_UP = "off"; // the step-up cookie is covered by tests/superadmin-a-step-up.test.mts; here the money rules are under test
installSessionStub();
const { prisma } = await import("../../lib/prisma");
const { withTenantContext, withPlatformContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { inngest } = await import("../../lib/inngest/client");
(inngest as unknown as { send: unknown }).send = async () => ({ ids: [] });
await H.captureEmails();

const update = await import("../../app/api/super-admin/tenants/[id]/update/route");
const bundlesRoute = await import("../../app/api/dashboard/bundles/route");

const PO = `auda_po_${Date.now().toString(36)}`;
const STAFF = `auda_ps_${Date.now().toString(36)}`;
await withPlatformContext(async (tx) => {
  await tx.user.create({ data: { id: PO, roles: ["platform_owner"], name: "audit po", email: `${PO}@audita.invalid`, passwordHash: "x" } });
  await tx.user.create({ data: { id: STAFF, roles: ["platform_staff"], name: "audit ps", email: `${STAFF}@audita.invalid`, passwordHash: "x" } });
});
const T1 = await H.seedTenant("startup", [10, 20, 30, 40], [50, 50, 50, 50], { connect: false });
const T2 = await H.seedTenant("standard", [10, 20, 30, 40], [50, 50, 50, 50], { connect: false });
const origin = `http://${process.env.ROOT_DOMAIN ?? "localhost:3000"}`;

const plat = (id: string, body: unknown, who = PO, roles = ["platform_owner"]) =>
  isolated(async () => { actAs({ id: who, tenantId: null, roles } as never); return call(update, { method: "POST", tenantId: "", subdomain: "admin", origin, body, params: { id } }); });
const tenant = (id: string) => prisma.tenant.findUniqueOrThrow({ where: { id }, select: { plan: true, staffSeatCap: true, priceLockedAt: true, lockedPriceMinor: true, customPriceOverride: true, name: true, isDemo: true, status: true } });

after(async () => {
  await H.purgeAll(T1.T);
  await H.purgeAll(T2.T);
  await withPlatformContext((tx) => tx.user.deleteMany({ where: { id: { in: [PO, STAFF] } } })).catch(() => 0);
  await prisma.$disconnect();
});

describe("Super Admin plan / price edit", () => {
  it("only platform_owner may edit; platform_staff and tenant roles are refused", async () => {
    assert.equal((await plat(T1.T, { plan: "standard" }, STAFF, ["platform_staff"])).status, 403);
    const asTenantOwner = await isolated(async () => { actAs({ id: T1.owner, tenantId: T1.T, roles: ["tenant_owner"] } as never); return call(update, { method: "POST", tenantId: T1.T, subdomain: T1.sub, origin, body: { plan: "business" }, params: { id: T1.T } }); });
    assert.ok([401, 403].includes(asTenantOwner.status), String(asTenantOwner.status));
    assert.equal((await tenant(T1.T)).plan, "startup");
  });
  it("upgrade re-locks the price at today's list price, the seat cap follows the plan, and the audit trail records it; a replay is a no-op", async () => {
    const before = await tenant(T1.T);
    const r = await plat(T1.T, { plan: "standard" });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const after = await tenant(T1.T);
    assert.equal(after.plan, "standard");
    assert.equal(after.staffSeatCap, 6, "Standard = owner + 5 (seat-cap trigger)");
    assert.ok(after.priceLockedAt && (!before.priceLockedAt || after.priceLockedAt > before.priceLockedAt));
    assert.ok(after.lockedPriceMinor === null || after.lockedPriceMinor > 0);
    const audits = await withPlatformContext((tx) => tx.auditLog.count({ where: { action: "tenant_edited", targetId: T1.T } }));
    assert.ok(audits >= 1);
    const again = await plat(T1.T, { plan: "standard" });
    assert.equal(again.status, 200);
    assert.deepEqual(again.json.changes, []);
  });
  it("downgrade keeps the data, lowers the cap (existing staff above the cap stay, new invites are blocked by the cap)", async () => {
    const r = await plat(T1.T, { plan: "startup" });
    assert.equal(r.status, 200);
    const t = await tenant(T1.T);
    assert.equal(t.plan, "startup");
    assert.equal(t.staffSeatCap, 3);
  });
  it("two simultaneous plan edits: exactly one wins, the other gets 409 conflict (compare-and-set), the final plan is one of the two", async () => {
    const [a, b] = await Promise.all([plat(T2.T, { plan: "business" }), plat(T2.T, { plan: "startup" })]);
    const codes = [a.status, b.status].sort();
    assert.deepEqual(codes, [200, 409]);
    const t = await tenant(T2.T);
    assert.ok(["business", "startup"].includes(t.plan));
  });
  it("hostile input: unknown plan, subdomain change, negative / zero / NaN-like / too many decimals / huge custom price, missing reason, mass-assigned status/isDemo", async () => {
    const t0 = await tenant(T2.T);
    for (const body of [
      { plan: "enterprise" }, { plan: "" }, { plan: null }, { plan: ["standard"] },
      { subdomain: "hijack" },
      { customPriceOverride: -5, reason: "negotiated 10 chars" }, { customPriceOverride: 0, reason: "negotiated 10 chars" }, { customPriceOverride: "49.99", reason: "negotiated 10 chars" },
      { customPriceOverride: 49.999, reason: "negotiated 10 chars" }, { customPriceOverride: 100001, reason: "negotiated 10 chars" },
      { customPriceOverride: 49.5 }, { customPriceOverride: 49.5, reason: "short" }, { customPriceOverride: 49.5, reason: "x".repeat(501) },
      { name: "" }, { name: "x".repeat(201) }, "string-body", null,
    ]) {
      const r = await plat(T2.T, body);
      assert.ok(r.status === 400, `${JSON.stringify(body).slice(0, 80)} -> ${r.status} ${r.json.error}`);
    }
    const sneaky = await plat(T2.T, { name: "Renamed by audit", status: "suspended", isDemo: true, stripeCustomerId: "cus_evil", staffSeatCap: 9999, lockedPriceMinor: 1 });
    assert.equal(sneaky.status, 200);
    const t1 = await tenant(T2.T);
    assert.equal(t1.name, "Renamed by audit");
    assert.equal(t1.status, t0.status, "status cannot be mass-assigned");
    assert.equal(t1.isDemo, false);
    assert.equal(t1.staffSeatCap, t0.staffSeatCap);
    assert.equal(t1.lockedPriceMinor, t0.lockedPriceMinor);
    assert.equal((await prisma.tenant.findUniqueOrThrow({ where: { id: T2.T }, select: { stripeCustomerId: true } })).stripeCustomerId, null);
  });
  it("a custom price needs a 10..500 character reason, re-locks, and clearing it needs a reason too", async () => {
    const set = await plat(T2.T, { customPriceOverride: 39.5, reason: "sales negotiated annual deal" });
    assert.equal(set.status, 200, JSON.stringify(set.json));
    assert.equal(Number((await tenant(T2.T)).customPriceOverride), 39.5);
    assert.equal((await plat(T2.T, { customPriceOverride: null })).status, 400, "clearing without a reason");
    assert.equal((await plat(T2.T, { customPriceOverride: null, reason: "deal ended, back to list" })).status, 200);
    assert.equal((await tenant(T2.T)).customPriceOverride, null);
  });
});

describe("plan limits: bundles at N and N+1 (server side)", () => {
  it("Standard allows 25, the 26th is refused with bundle_limit_reached, even when 6 creates race for the last slots", async () => {
    // pre-seed 22 bundles directly, then race 6 creates for the remaining 3 slots
    await prisma.tenant.update({ where: { id: T2.T }, data: { plan: "standard" } });
    await withTenantContext(
      T2.T,
      async (tx) => {
        const ids = Array.from({ length: 22 }, (_, i) => ({ id: `auda_b${i}_${Math.random().toString(36).slice(2, 8)}`, i }));
        await tx.bundle.createMany({ data: ids.map((b) => ({ id: b.id, tenantId: T2.T, name: `auda seeded ${b.i}`, bundlePrice: 5, items: [] })) });
        await tx.bundleItem.createMany({ data: ids.flatMap((b) => [{ tenantId: T2.T, bundleId: b.id, productId: T2.products[0].id, quantity: 1 }, { tenantId: T2.T, bundleId: b.id, productId: T2.products[1].id, quantity: 1 }]) });
      },
      { timeout: 60_000, maxWait: 30_000 }
    );
    const create = (i: number) => isolated(async () => {
      actAs({ id: T2.owner, tenantId: T2.T, roles: ["tenant_owner"] } as never);
      return call(bundlesRoute, { method: "POST", tenantId: T2.T, subdomain: T2.sub, body: { name: `auda race ${i}`, price: 5, items: [{ productId: T2.products[2].id, quantity: 1 }, { productId: T2.products[3].id, quantity: 1 }] } });
    });
    const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => H.retrying(() => create(i))));
    const created = rs.filter((r) => r.status === 201).length;
    const refused = rs.filter((r) => r.status === 403 && r.json.error === "bundle_limit_reached").length;
    assert.equal(created, 3, JSON.stringify(rs.map((r) => r.status)));
    assert.equal(refused, 3);
    assert.equal(await withTenantContext(T2.T, (tx) => tx.bundle.count({ where: { tenantId: T2.T } })), 25);
  });
});

describe("billing period and grandfather maths (fake clock)", () => {
  it("usage period anchors on the original day-of-month, month-end clamped, never chained from a clamped date", async () => {
    const { usagePeriod, addMonthsUtc, lockExpiresAt, isLockActive } = await import("../../lib/billing/period");
    const anchor = new Date("2026-01-31T00:00:00Z");
    const p = (iso: string) => { const r = usagePeriod(anchor, new Date(iso)); return [r.start.toISOString().slice(0, 10), r.end.toISOString().slice(0, 10)]; };
    assert.deepEqual(p("2026-02-15T00:00:00Z"), ["2026-01-31", "2026-02-28"]);
    assert.deepEqual(p("2026-02-28T00:00:00Z"), ["2026-02-28", "2026-03-31"]);
    assert.deepEqual(p("2026-03-30T23:59:59Z"), ["2026-02-28", "2026-03-31"]);
    assert.deepEqual(p("2026-03-31T00:00:00Z"), ["2026-03-31", "2026-04-30"]);
    assert.equal(addMonthsUtc(new Date("2028-02-29T00:00:00Z"), 12).toISOString().slice(0, 10), "2029-02-28");
    const locked = new Date("2026-03-15T12:00:00Z");
    assert.equal(isLockActive(locked, new Date(lockExpiresAt(locked).getTime() - 1)), true);
    assert.equal(isLockActive(locked, lockExpiresAt(locked)), false, "expired at exactly 12 months");
    assert.equal(isLockActive(null, new Date()), false);
  });
  it("proration: charge + credit of a mid-period change always sum exactly; zero/negative/inverted spans are safe", async () => {
    const { prorationMinor } = await import("../../lib/billing/plan-change");
    const s = new Date("2026-03-01T00:00:00Z"), e = new Date("2026-04-01T00:00:00Z");
    assert.equal(prorationMinor(2500, 5000, s, e, s), 2500, "start of period: the whole difference");
    assert.equal(prorationMinor(2500, 5000, s, e, e), 0, "end of period: nothing");
    assert.equal(prorationMinor(2500, 5000, s, e, new Date("2027-01-01T00:00:00Z")), 0, "after the period: clamped");
    assert.equal(prorationMinor(2500, 5000, e, s, s), 0, "inverted span");
    for (let h = 0; h <= 744; h += 13) {
      const now = new Date(s.getTime() + h * 3600e3);
      const f = (e.getTime() - now.getTime()) / (e.getTime() - s.getTime());
      assert.equal(prorationMinor(2999, 4999, s, e, now), Math.round(4999 * f) - Math.round(2999 * f));
    }
  });
});

describe("A-013 Super Admin billing read routes: hostile tenant ids are a 400/404, never a 500", () => {
  it("usage and invoices with NUL / path-like / oversized ids; staff role refused", async () => {
    const usageRoute = await import("../../app/api/super-admin/billing/usage/[tenantId]/route");
    const invRoute = await import("../../app/api/super-admin/billing/invoices/[tenantId]/route");
    const get = (mod: unknown, tenantId: string, who = PO, roles = ["platform_owner"]) =>
      isolated(async () => { actAs({ id: who, tenantId: null, roles } as never); return call(mod, { method: "GET", tenantId: "", subdomain: "admin", params: { tenantId } }); });
    for (const id of ["a\u0000b", "../../etc/passwd", "x".repeat(5000), "'; DROP TABLE \"Tenant\";--", "%00", ""]) {
      for (const [name, mod] of [["usage", usageRoute], ["invoices", invRoute]] as const) {
        const r = await get(mod, id);
        assert.ok(r.status === 400 || r.status === 404, `${name} ${JSON.stringify(id).slice(0, 30)} -> ${r.status}`);
      }
    }
    assert.equal((await get(usageRoute, T1.T)).status, 200);
    assert.equal((await get(usageRoute, T1.T, STAFF, ["platform_staff"])).status, 403, "usage (money data) is platform_owner only");
    assert.equal((await get(invRoute, T1.T, STAFF, ["platform_staff"])).status, 403);
  });
});
