// F-2107: a base-price change while volume tiers survive is refused (409) until the staff member confirms, so tier discounts cannot silently deepen.
// Real route + DB, throwaway tenant.
import assert from "node:assert/strict";
import { actAs, call, createTenant, installSessionStub, purgeTenant } from "../helpers/r12i.mts";

installSessionStub();
const run = Date.now().toString(36);
const sub = `f2107-${run}`;
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const one = await import("../../app/api/dashboard/products/[id]/route");
const T = await createTenant(sub, "business", `f2107 ${run}`);
const OWNER = `f2107_owner_${run}`;
try {
  const img = `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload/agrosphere/${T}/products/x.png`;
  const { catId, pid } = await withTenantContext(T, async (tx) => {
    await tx.user.create({ data: { id: OWNER, tenantId: T, roles: ["tenant_owner"], name: "o", email: `${OWNER}@example.test`, passwordHash: "x" } });
    const c = await tx.category.create({ data: { tenantId: T, name: "C", icon: "Leaf" } as never });
    const p = await tx.product.create({
      data: { tenantId: T, name: "Seeded", description: "Short seeded text.", categoryId: c.id, price: 150, currency: "USD", images: [img], stock: 3, regulatoryClass: "general_use", isActive: true, priceBreaks: [{ minQty: 10, price: 135 }] } as never,
    });
    return { catId: c.id, pid: p.id };
  });
  actAs({ id: OWNER, tenantId: T, roles: ["tenant_owner"] });
  const base = { tenantId: T, subdomain: sub };
  const body = (over: Record<string, unknown> = {}) => ({ name: "Seeded", description: "Short seeded text.", categoryId: catId, price: 150, currency: "USD", images: [img], stock: 3, regulatoryClass: "general_use", isActive: true, ...over });
  const patch = (b: unknown) => call(one, { ...base, method: "PATCH", body: b, params: { id: pid } });
  const row = async () => withTenantContext(T, (tx) => tx.product.findUnique({ where: { id: pid }, select: { price: true, priceBreaks: true } }));

  // a small base rise: the 135 tier would now be a 10 percent deeper discount than the merchant set, so it needs review
  const r1 = await patch(body({ price: 160 }));
  assert.equal(r1.status, 409, JSON.stringify(r1.json));
  assert.equal((r1.json as { error: string }).error, "large_price_change");
  assert.match((r1.json as { message: string }).message, /tiers/);
  assert.equal(Number((await row())!.price), 150, "blocked save changed nothing");

  // unchanged price with tiers passes without confirmation
  const r2 = await patch(body({ name: "Renamed" }));
  assert.equal(r2.status, 200, JSON.stringify(r2.json));

  // confirmed: saved and the tier table is kept
  const r3 = await patch(body({ price: 160, confirmLargeChange: true }));
  assert.equal(r3.status, 200, JSON.stringify(r3.json));
  const after = await row();
  assert.equal(Number(after!.price), 160);
  assert.deepEqual(after!.priceBreaks, [{ minQty: 10, price: 135 }]);

  // a base drop below the tier removes it, so no tier is left to review and the save passes
  const r4 = await patch(body({ price: 130 }));
  assert.equal(r4.status, 200, JSON.stringify(r4.json));
  console.log("all passed");
} finally {
  await purgeTenant(T);
  await prisma.$disconnect();
}
