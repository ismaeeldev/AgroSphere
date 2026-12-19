// Audit C-010: a seeded product with a <20-word description must stay editable (price/unpublish) via PATCH; changing it to another short text and creating stay strict.
// Run: npx tsx --env-file=.env.local tests/audit/audit-c-description-edit-db.test.mts
import assert from "node:assert/strict";
import { actAs, call, createTenant, installSessionStub, purgeTenant } from "../helpers/r12i.mts";

installSessionStub();
const run = Date.now().toString(36);
const sub = `auditc2-${run}`;
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const products = await import("../../app/api/dashboard/products/route");
const one = await import("../../app/api/dashboard/products/[id]/route");
const T = await createTenant(sub, "business", `auditc2 ${run}`);
const OWNER = `auditc2_owner_${run}`;
try {
  const img = `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload/agrosphere/${T}/products/x.png`;
  const { catId, pid } = await withTenantContext(T, async (tx) => {
    await tx.user.create({ data: { id: OWNER, tenantId: T, roles: ["tenant_owner"], name: "o", email: `${OWNER}@example.test`, passwordHash: "x" } });
    const c = await tx.category.create({ data: { tenantId: T, name: "C", icon: "Leaf" } as never });
    const p = await tx.product.create({ data: { tenantId: T, name: "Seeded", description: "Short seeded text.", categoryId: c.id, price: 9, currency: "USD", images: [img], stock: 3, regulatoryClass: "general_use", isActive: true } as never });
    return { catId: c.id, pid: p.id };
  });
  actAs({ id: OWNER, tenantId: T, roles: ["tenant_owner"] });
  const base = { tenantId: T, subdomain: sub };
  const body = (over: Record<string, unknown> = {}) => ({ name: "Seeded", description: "Short seeded text.", categoryId: catId, price: 12, currency: "USD", images: [img], stock: 3, regulatoryClass: "general_use", isActive: true, ...over });
  const patch = (b: unknown) => call(one, { ...base, method: "PATCH", body: b, params: { id: pid } });
  const r1 = await patch(body());
  assert.equal(r1.status, 200, `unchanged short description must allow price edit: ${JSON.stringify(r1.json)}`);
  const r2 = await patch(body({ isActive: false }));
  assert.equal(r2.status, 200, "unpublish allowed");
  const r3 = await patch(body({ description: "Another short text." }));
  assert.equal(r3.status, 400, "changing to a new short description stays rejected");
  const r4 = await patch(body({ description: "   " }));
  assert.equal(r4.status, 400, "blank description rejected");
  const r5 = await call(products, { ...base, method: "POST", body: { ...body(), sku: "N1", description: "too short" } });
  assert.equal(r5.status, 400, "create stays strict");
  console.log("all passed");
} finally {
  await purgeTenant(T);
  await prisma.$disconnect();
}
