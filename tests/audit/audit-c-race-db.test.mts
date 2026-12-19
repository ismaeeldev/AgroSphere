// Audit C-013 (ticket reply vs close race) and C-014 (product rating recompute race) against real Neon, THROWAWAY tenant (tag auda, purged).
// Run: npx tsx --env-file=.env.local tests/audit/audit-c-race-db.test.mts
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { addTenantReply } = await import("../../lib/support/tenant-service");
const { addStaffReply, staffTransition } = await import("../../lib/support/staff-service");
const { recomputeProductRating } = await import("../../lib/reviews/storefront");

const noMail = (async () => true) as never; // nothing is sent
const fx = await H.seedTenant("business", [10], [50]);
try {
  const staff = { id: fx.admin, name: "staff" };
  const tenantActor = { id: fx.owner, name: "owner" } as never;
  // C-013: resolved ticket; tenant reply and staff close fire together. Both succeeding means the reply landed on a ticket that was closed.
  let bothOk = 0;
  const N = 12;
  for (let i = 0; i < N; i++) {
    const t = await withTenantContext(fx.T, (tx) =>
      tx.supportTicket.create({ data: { tenantId: fx.T, type: "tenant_support", status: "resolved", submittedBy: "o@example.test", submittedByUserId: fx.owner, subject: `race ${i}`, body: "b", resolvedAt: new Date() } }),
    );
    const [rep, close] = await Promise.all([addTenantReply(fx.T, tenantActor, t.id, "late reply", { mail: noMail }), staffTransition(staff, t.id, "closed", { mail: noMail })]);
    if (rep.kind === "ok" && close.kind === "ok") bothOk++;
    const final = await withTenantContext(fx.T, (tx) => tx.supportTicket.findUniqueOrThrow({ where: { id: t.id }, select: { status: true } }));
    if (rep.kind === "ok" && close.kind === "ok") assert.equal(final.status, "closed");
    // staff reply vs close
    const t2 = await withTenantContext(fx.T, (tx) => tx.supportTicket.create({ data: { tenantId: fx.T, type: "tenant_support", status: "resolved", submittedBy: "o@example.test", subject: `race2 ${i}`, body: "b" } }));
    const [r2, c2] = await Promise.all([addStaffReply(staff, t2.id, "staff reply", { mail: noMail }), staffTransition(staff, t2.id, "closed", { mail: noMail })]);
    // staff reply vs close: either order is legal (a staff reply does not reopen); the point is neither call may throw/deadlock
    assert.ok(["ok", "closed"].includes(r2.kind) && ["ok", "illegal"].includes(c2.kind), `staff reply/close outcomes ${r2.kind}/${c2.kind}`);
  }
  assert.equal(bothOk, 0, `tenant reply landed on a ticket closed at the same moment ${bothOk}/${N} times`);

  // C-014: six hidden reviews unhidden in parallel, each in its own tx that also recomputes. Stored average must equal the real average.
  const p = fx.products[0].id;
  const ratings = [1, 2, 3, 4, 5, 5];
  const ids: string[] = [];
  for (let i = 0; i < ratings.length; i++) {
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "delivered" });
    const r = await withTenantContext(fx.T, (tx) => tx.productReview.create({ data: { tenantId: fx.T, productId: p, customerId: fx.c1, orderId: o.id, rating: ratings[i], body: "x", hiddenAt: new Date() } }));
    ids.push(r.id);
  }
  await Promise.all(
    ids.map((id) =>
      withTenantContext(fx.T, async (tx) => {
        await tx.productReview.update({ where: { id }, data: { hiddenAt: null } });
        await recomputeProductRating(tx, fx.T, p);
      }),
    ),
  );
  const prod = await withTenantContext(fx.T, (tx) => tx.product.findUniqueOrThrow({ where: { id: p }, select: { rating: true } }));
  const expected = Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 100) / 100;
  assert.equal(Number(prod.rating), expected, "stored rating must equal the average of all visible reviews");
  console.log("all passed");
} finally {
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
}
