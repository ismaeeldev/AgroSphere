// The demo reset must return a demo tenant to exactly its seeded state: rows created by QA runs / visitors (products, tickets,
// messages, uploads, storage counter) are removed. Real Neon, THROWAWAY demo-like tenant (tag cz3), never the real demo tenant.
// Run: npx tsx --env-file=.env.local tests/infra-ops/demo-reset-removes-qa-db.test.mts
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../lib/demo/provision");

const sub = `cz3-${Date.now().toString(36)}`;
let pass = 0;
const ok = (n: string) => { pass++; console.log("ok  " + n); };
try {
  const first = await provisionDemoTenant({ subdomain: sub, trigger: "test" });
  const T = first.tenantId;
  const state = () => withTenantContext(T, async (tx) => ({
    products: await tx.product.count({ where: { tenantId: T } }), categories: await tx.category.count({ where: { tenantId: T } }),
    messages: await tx.customerMessage.count({ where: { tenantId: T } }),
    assets: await tx.uploadedAsset.count({ where: { tenantId: T } }), orders: await tx.order.count({ where: { tenantId: T } }),
    storage: Number((await tx.tenant.findUniqueOrThrow({ where: { id: T }, select: { storageUsedBytes: true } })).storageUsedBytes),
  }));
  const base = await state();
  const cat = await withTenantContext(T, (tx) => tx.category.findFirstOrThrow({ where: { tenantId: T }, select: { id: true } }));
  await withTenantContext(T, async (tx) => {
    await tx.product.create({ data: { tenantId: T, categoryId: cat.id, name: "QA cz3 product", description: "d", price: 1, stock: 1, images: [] } });
    await tx.customerMessage.create({ data: { tenantId: T, name: "QA", email: "qa@example.test", subject: "QA cz3", body: "b" } });
    await tx.uploadedAsset.create({ data: { tenantId: T, url: "https://example.invalid/cz3.png", bytes: 5000 } });
    await tx.tenant.update({ where: { id: T }, data: { storageUsedBytes: { increment: 5000 } } });
  });
  const dirty = await state();
  assert.equal(dirty.products, base.products + 1);
  assert.equal(dirty.messages, 1);
  assert.equal(dirty.assets, 1);
  assert.equal(dirty.storage, base.storage + 5000);
  ok("QA rows exist before the reset");
  await provisionDemoTenant({ subdomain: sub, trigger: "test" });
  const clean = await state();
  assert.deepEqual(clean, base);
  ok("reset removes QA product, customer message, upload row and restores storage counter to the seeded value");
} finally {
  await deleteThrowawayDemoTenant(sub).catch((e) => console.error("cleanup failed", String(e).slice(0, 300)));
  console.log("leftover cz3 tenants:", await prisma.tenant.count({ where: { subdomain: { startsWith: "cz3" } } }));
  await prisma.$disconnect();
}
console.log(`${pass}/2 passed`);
