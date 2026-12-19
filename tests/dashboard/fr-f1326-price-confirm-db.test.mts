// F-1326: a price edit of more than 50% is refused with 409 large_price_change until confirmLargeChange:true is sent. Real route + DB, throwaway tenant.
import assert from "node:assert/strict";
import { actAs, call, createTenant, installSessionStub, purgeTenant } from "../helpers/r12i.mts";

installSessionStub();
const run = Date.now().toString(36);
const sub = `f1326-${run}`;
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const one = await import("../../app/api/dashboard/products/[id]/route");
const T = await createTenant(sub, "business", `f1326 ${run}`);
const OWNER = `f1326_owner_${run}`;
try {
  const img = `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload/agrosphere/${T}/products/x.png`;
  const { catId, pid } = await withTenantContext(T, async (tx) => {
    await tx.user.create({ data: { id: OWNER, tenantId: T, roles: ["tenant_owner"], name: "o", email: `${OWNER}@example.test`, passwordHash: "x" } });
    const c = await tx.category.create({ data: { tenantId: T, name: "C", icon: "Leaf" } as never });
    const p = await tx.product.create({ data: { tenantId: T, name: "Seeded", description: "Short seeded text.", categoryId: c.id, price: 150, currency: "USD", images: [img], stock: 3, regulatoryClass: "general_use", isActive: true } as never });
    return { catId: c.id, pid: p.id };
  });
  actAs({ id: OWNER, tenantId: T, roles: ["tenant_owner"] });
  const base = { tenantId: T, subdomain: sub };
  const body = (over: Record<string, unknown> = {}) => ({ name: "Seeded", description: "Short seeded text.", categoryId: catId, price: 150, currency: "USD", images: [img], stock: 3, regulatoryClass: "general_use", isActive: true, ...over });
  const patch = (b: unknown) => call(one, { ...base, method: "PATCH", body: b, params: { id: pid } });
  const priceNow = async () => Number((await withTenantContext(T, (tx) => tx.product.findUnique({ where: { id: pid }, select: { price: true } })))!.price);

  const r1 = await patch(body({ price: 1500 }));
  assert.equal(r1.status, 409, JSON.stringify(r1.json));
  assert.equal((r1.json as { error: string }).error, "large_price_change");
  assert.equal(await priceNow(), 150, "blocked save changed nothing");
  const r2 = await patch(body({ price: 160 }));
  assert.equal(r2.status, 200, "small edit passes without confirmation");
  const r3 = await patch(body({ price: 1600, confirmLargeChange: true }));
  assert.equal(r3.status, 200, JSON.stringify(r3.json));
  assert.equal(await priceNow(), 1600);
  console.log("all passed");
} finally {
  await purgeTenant(T);
  await prisma.$disconnect();
}
